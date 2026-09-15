import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApplicationStatus, ShipmentStatus } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { decryptSecret, encryptSecret } from '../auth/secret-crypto';
import { PrismaService } from '../common/prisma.service';
import { mayMarkReturned, mayReportLost, outcomeNotice } from './shipment-outcomes';

/**
 * Where a creator's parcel goes, and what happened to it.
 *
 * The address is the most sensitive thing this platform holds — it is where
 * a person lives — so the identifying columns are encrypted at rest under
 * their own key, the same treatment social tokens and two-factor secrets
 * already get. A separate key so that a compromise of one secret class does
 * not cascade to the others.
 *
 * It costs this feature nothing: an address here is only ever displayed or
 * printed on a label. Nothing searches or sorts on one, which is the usual
 * reason not to encrypt a column.
 *
 * `state` and `country` stay readable. Logistics and tax group by them, and
 * neither identifies anyone on their own.
 */

export type AddressInput = {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  postalCode: string;
  phone: string;
  state: string;
  country?: string;
};

export type AddressOut = AddressInput & { id: string; isDefault: boolean };

@Injectable()
export class ShippingService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  /**
   * Refuses to work rather than storing an address in the clear.
   *
   * The same shape social connections use for their key. A server without
   * this configured should not accept an address at all — writing one
   * unencrypted "just for now" is how plaintext addresses end up in a dump.
   */
  private key(): string {
    const key = this.config.get<string>('SHIPPING_ENCRYPTION_KEY');
    if (!key?.trim()) {
      throw new ServiceUnavailableException(
        'Product seeding is not configured on this server (SHIPPING_ENCRYPTION_KEY is unset).',
      );
    }
    return key;
  }

  private encode(a: AddressInput) {
    const k = this.key();
    return {
      nameEnc: encryptSecret(a.name, k),
      line1Enc: encryptSecret(a.line1, k),
      line2Enc: a.line2 ? encryptSecret(a.line2, k) : '',
      cityEnc: encryptSecret(a.city, k),
      postalCodeEnc: encryptSecret(a.postalCode, k),
      phoneEnc: encryptSecret(a.phone, k),
      state: a.state,
      country: a.country ?? 'IN',
    };
  }

  private decode(row: {
    id: string;
    nameEnc: string; line1Enc: string; line2Enc: string; cityEnc: string;
    postalCodeEnc: string; phoneEnc: string; state: string; country: string;
    isDefault: boolean;
  }): AddressOut {
    const k = this.key();
    return {
      id: row.id,
      name: decryptSecret(row.nameEnc, k),
      line1: decryptSecret(row.line1Enc, k),
      line2: row.line2Enc ? decryptSecret(row.line2Enc, k) : '',
      city: decryptSecret(row.cityEnc, k),
      postalCode: decryptSecret(row.postalCodeEnc, k),
      phone: decryptSecret(row.phoneEnc, k),
      state: row.state,
      country: row.country,
      isDefault: row.isDefault,
    };
  }

  async addAddress(userId: string, input: AddressInput): Promise<AddressOut> {
    for (const [field, value] of Object.entries({
      name: input.name, line1: input.line1, city: input.city,
      postalCode: input.postalCode, phone: input.phone, state: input.state,
    })) {
      if (!String(value ?? '').trim()) {
        throw new BadRequestException(`${field} is required to send a parcel.`);
      }
    }

    const existing = await this.prisma.shippingAddress.count({
      where: { userId, deletedAt: null },
    });

    const row = await this.prisma.shippingAddress.create({
      data: { userId, ...this.encode(input), isDefault: existing === 0 },
    });
    return this.decode(row);
  }

  async listAddresses(userId: string): Promise<AddressOut[]> {
    const rows = await this.prisma.shippingAddress.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => this.decode(r));
  }

  async setDefault(userId: string, addressId: string) {
    const row = await this.prisma.shippingAddress.findFirst({
      where: { id: addressId, userId, deletedAt: null },
    });
    if (!row) throw new NotFoundException('No such address.');

    await this.prisma.$transaction([
      this.prisma.shippingAddress.updateMany({ where: { userId }, data: { isDefault: false } }),
      this.prisma.shippingAddress.update({ where: { id: addressId }, data: { isDefault: true } }),
    ]);
    return { id: addressId, isDefault: true };
  }

  /**
   * Soft delete, because a shipment may still refer to where it went.
   *
   * The shipment holds its own encrypted copy, so removing the address does
   * not orphan anything — but a creator removing an address should not make
   * their own delivery history unreadable either.
   */
  async removeAddress(userId: string, addressId: string) {
    const row = await this.prisma.shippingAddress.findFirst({
      where: { id: addressId, userId, deletedAt: null },
    });
    if (!row) throw new NotFoundException('No such address.');
    await this.prisma.shippingAddress.update({
      where: { id: addressId },
      data: { deletedAt: new Date(), isDefault: false },
    });
    return { removed: true };
  }

  // ── Shipments ───────────────────────────────────────────────────────

  /** The brand asking a creator where to send something. */
  async requestAddress(
    campaignId: string,
    brandId: string,
    creatorId: string,
    product: { name: string; description?: string; declaredValueMinor?: bigint; quantity?: number },
  ) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true, type: true },
    });
    if (!campaign || campaign.brandId !== brandId) throw new NotFoundException('No such campaign.');
    if (campaign.type !== 'PRODUCT_SEEDING') {
      throw new BadRequestException(
        'Only a product seeding campaign ships anything. Change the campaign type first.',
      );
    }

    /**
     * The creator has to actually be on this campaign.
     *
     * The campaign was checked and the creator was not, so `creatorId` was any
     * user id the caller cared to send. What this endpoint does is ask somebody
     * for their home address — the creator sees a shipment waiting and is
     * prompted to supply one — so an unchecked id turned "I run a brand
     * account" into "I can ask any user on the platform where they live, under
     * a campaign name they have never heard of".
     *
     * ACCEPTED or COMPLETED, because both mean the creator agreed to work on
     * this campaign. A pending or shortlisted applicant has not, and the point
     * of seeding is that the product follows the agreement.
     */
    const application = await this.prisma.campaignApplication.findFirst({
      where: {
        campaignId,
        creatorId,
        status: { in: [ApplicationStatus.ACCEPTED, ApplicationStatus.COMPLETED] },
      },
      select: { id: true },
    });
    if (!application) {
      throw new BadRequestException(
        'That creator has not been accepted onto this campaign. Accept their application first.',
      );
    }

    const shipment = await this.prisma.shipment.create({
      data: {
        campaignId,
        creatorId,
        productName: product.name,
        productDescription: product.description ?? '',
        declaredValueMinor: product.declaredValueMinor ?? 0n,
        quantity: product.quantity ?? 1,
        status: ShipmentStatus.REQUESTED,
      },
    });

    await this.audit.record({
      userId: brandId,
      action: 'seeding.address_requested',
      resourceType: 'shipment',
      resourceId: shipment.id,
      // The product, not the person's address. An audit log is not the place
      // to make a second copy of where somebody lives.
      metadata: { campaignId, creatorId, product: product.name },
    });

    return shipment;
  }

  /**
   * The creator answering with an address.
   *
   * The shipment stores a copy, not a reference. A creator who moves house
   * must not silently rewrite where last month's parcel was sent, and a
   * dispute about a parcel that never arrived is unanswerable if the
   * address it went to has changed underneath it.
   */
  async provideAddress(shipmentId: string, creatorId: string, addressId: string) {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId } });
    if (!shipment || shipment.creatorId !== creatorId) throw new NotFoundException('No such shipment.');
    if (shipment.status !== ShipmentStatus.REQUESTED) {
      throw new BadRequestException('That shipment already has an address.');
    }

    const address = await this.prisma.shippingAddress.findFirst({
      where: { id: addressId, userId: creatorId, deletedAt: null },
    });
    if (!address) throw new NotFoundException('No such address.');

    const snapshot = this.decode(address);
    return this.prisma.shipment.update({
      where: { id: shipmentId },
      data: {
        // Re-encrypted as one blob rather than stored field by field: it is
        // read as a whole, and never queried on.
        addressSnapshotEnc: encryptSecret(JSON.stringify(snapshot), this.key()),
        status: ShipmentStatus.ADDRESS_PROVIDED,
      },
    });
  }

  async markShipped(
    shipmentId: string,
    brandId: string,
    carrier: string,
    trackingNumber: string,
    trackingUrl = '',
  ) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { campaign: { select: { brandId: true } } },
    });
    if (!shipment || shipment.campaign.brandId !== brandId) {
      throw new NotFoundException('No such shipment.');
    }
    if (shipment.status !== ShipmentStatus.ADDRESS_PROVIDED) {
      throw new BadRequestException(
        shipment.status === ShipmentStatus.REQUESTED
          ? 'The creator has not given an address yet.'
          : 'That shipment has already been sent.',
      );
    }

    return this.prisma.shipment.update({
      where: { id: shipmentId },
      data: { carrier, trackingNumber, trackingUrl, status: ShipmentStatus.SHIPPED, shippedAt: new Date() },
    });
  }

  /**
   * The creator saying it arrived.
   *
   * Kept separate from a carrier marking it delivered, and both are stored,
   * because they disagree often enough to matter: a parcel marked delivered
   * that nobody received is exactly the case a seeding dispute turns on.
   */
  async confirmReceipt(shipmentId: string, creatorId: string, notes = '') {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId } });
    if (!shipment || shipment.creatorId !== creatorId) throw new NotFoundException('No such shipment.');
    if (shipment.status === ShipmentStatus.CONFIRMED) return shipment;
    if (shipment.status !== ShipmentStatus.SHIPPED && shipment.status !== ShipmentStatus.DELIVERED) {
      throw new BadRequestException('That shipment has not been sent yet.');
    }

    return this.prisma.shipment.update({
      where: { id: shipmentId },
      data: { status: ShipmentStatus.CONFIRMED, confirmedAt: new Date(), notes },
    });
  }

  /**
   * Reported missing, by either party.
   *
   * `ShipmentStatus.LOST` was declared and unreachable, so a parcel that went
   * astray stayed at SHIPPED forever and a creator was expected to produce
   * work for a product they never got, with nothing on the record.
   *
   * Who reported it is stored. When a courier says delivered and a creator
   * says nothing came, that disagreement is the whole substance of the case,
   * and a status alone cannot carry it.
   *
   * Moves no money. `declaredValueMinor` is real, and deciding who bears it is
   * a dispute — which this platform already has, and which the response points
   * at rather than settling here.
   */
  async reportLost(shipmentId: string, userId: string, reason: string) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { campaign: { select: { brandId: true } } },
    });
    // Same refusal for a shipment that is not yours as for one that does not
    // exist, so ids cannot be probed.
    const isCreator = shipment?.creatorId === userId;
    const isBrand = shipment?.campaign.brandId === userId;
    if (!shipment || (!isCreator && !isBrand)) throw new NotFoundException('No such shipment.');

    const verdict = mayReportLost(shipment.status);
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    const updated = await this.prisma.shipment.update({
      where: { id: shipmentId },
      data: {
        status: ShipmentStatus.LOST,
        lostAt: new Date(),
        lostReportedById: userId,
        resolutionNotes: reason.slice(0, 500),
      },
    });

    return { ...updated, notice: outcomeNotice(ShipmentStatus.LOST, shipment.declaredValueMinor) };
  }

  /**
   * Marked as back with the brand.
   *
   * The brand only: it means they physically have it, which nobody else can
   * confirm — and a creator who could mark it returned could close a shipment
   * they had actually kept.
   *
   * Allowed after CONFIRMED, unlike a loss report. A loaned product received,
   * used and sent back is the ordinary ending for a loan, and refusing it
   * would leave that unrecordable.
   */
  async markReturned(shipmentId: string, userId: string, notes: string) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { campaign: { select: { brandId: true } } },
    });
    const isBrand = shipment?.campaign.brandId === userId;
    const isCreator = shipment?.creatorId === userId;
    if (!shipment || (!isBrand && !isCreator)) throw new NotFoundException('No such shipment.');

    const verdict = mayMarkReturned(shipment.status, isBrand);
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    const updated = await this.prisma.shipment.update({
      where: { id: shipmentId },
      data: {
        status: ShipmentStatus.RETURNED,
        returnedAt: new Date(),
        resolutionNotes: notes.slice(0, 500),
      },
    });

    return { ...updated, notice: outcomeNotice(ShipmentStatus.RETURNED, shipment.declaredValueMinor) };
  }

  /**
   * A shipment, with the address readable only by the two parties to it.
   *
   * The snapshot is decrypted for the brand that is sending and the creator
   * receiving, and for nobody else — an operator looking at a stuck queue
   * does not need somebody's home address to see that it is stuck.
   */
  async getShipment(shipmentId: string, viewerId: string) {
    const shipment = await this.prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: { campaign: { select: { id: true, title: true, brandId: true } } },
    });
    if (!shipment) throw new NotFoundException('No such shipment.');

    const isParty = shipment.creatorId === viewerId || shipment.campaign.brandId === viewerId;
    if (!isParty) throw new NotFoundException('No such shipment.');

    const address = shipment.addressSnapshotEnc
      ? (JSON.parse(decryptSecret(shipment.addressSnapshotEnc, this.key())) as AddressOut)
      : null;

    const { addressSnapshotEnc: _hidden, ...rest } = shipment;
    return { ...rest, address };
  }

  async listShipments(userId: string, as: 'creator' | 'brand') {
    return this.prisma.shipment.findMany({
      where: as === 'creator' ? { creatorId: userId } : { campaign: { brandId: userId } },
      orderBy: { createdAt: 'desc' },
      // Never the address blob in a list. It is decrypted one shipment at a
      // time, by somebody who opened it.
      select: {
        id: true, campaignId: true, creatorId: true, productName: true, quantity: true,
        status: true, carrier: true, trackingNumber: true, trackingUrl: true,
        requestedAt: true, shippedAt: true, deliveredAt: true, confirmedAt: true,
        campaign: { select: { id: true, title: true } },
      },
    });
  }
}
