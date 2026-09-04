import { ShipmentStatus } from '@prisma/client';

/**
 * When a seeded product does not arrive, or comes back.
 *
 * ── The gap ────────────────────────────────────────────────────────────
 *
 * `ShipmentStatus` has seven values and the service wrote five. A shipment
 * could go REQUESTED → ADDRESS_PROVIDED → SHIPPED → DELIVERED → CONFIRMED and
 * nothing else. RETURNED and LOST were declared and unreachable, so a parcel
 * that went missing sat at SHIPPED forever — and a creator was expected to
 * produce work for a product they never received, with the platform holding no
 * record that anything had gone wrong.
 *
 * `declaredValueMinor` is on the row, so this is money. Nothing here moves any:
 * recording that a product is gone is not the same as deciding who pays for it,
 * and the second is a dispute, which this platform already has.
 *
 * ── Who is allowed to say what ─────────────────────────────────────────
 *
 * **Lost — either party.** Each knows something the other cannot: the creator
 * that nothing arrived, the brand what the courier said. Letting only one
 * report it means the other watches a parcel they know is gone stay "shipped".
 * Who reported it is stored, because it is the first thing that matters when
 * the two disagree.
 *
 * **Returned — the brand only.** It means the product is physically back with
 * them. A creator cannot know a parcel reached somebody else's warehouse, and a
 * creator who could mark it returned could close a shipment they had actually
 * kept.
 */

export type Refusal = { ok: false; reason: string };
export type Verdict = { ok: true } | Refusal;

/** Nothing has left, so nothing can be lost or returned. */
const NOT_SENT: readonly ShipmentStatus[] = [
  ShipmentStatus.REQUESTED,
  ShipmentStatus.ADDRESS_PROVIDED,
];

/**
 * Whether a shipment can be reported missing.
 *
 * Not from CONFIRMED. The creator said they had it in their hands, and a
 * shipment cannot become lost after being received — that is a different
 * event, and calling it "lost" would erase their own confirmation.
 *
 * DELIVERED *is* allowed, and that is the case worth having: the courier says
 * delivered and the creator says nothing came. Those disagree, and the
 * disagreement is exactly what needs recording.
 */
export function mayReportLost(status: ShipmentStatus): Verdict {
  if (NOT_SENT.includes(status)) {
    return { ok: false, reason: 'That shipment has not been sent yet, so there is nothing to lose.' };
  }
  if (status === ShipmentStatus.CONFIRMED) {
    return {
      ok: false,
      reason:
        'This was confirmed as received. If something went wrong after that, raise a dispute rather than reporting it lost.',
    };
  }
  if (status === ShipmentStatus.LOST) {
    return { ok: false, reason: 'This is already reported lost.' };
  }
  if (status === ShipmentStatus.RETURNED) {
    return { ok: false, reason: 'This came back to you, so it is not lost.' };
  }
  return { ok: true };
}

/**
 * Whether a shipment can be marked as back with the brand.
 *
 * Allowed from CONFIRMED, unlike lost: a creator can genuinely receive a
 * loaned product, finish the campaign and send it back. Refusing that would
 * leave the only honest ending for a loan unrecordable.
 */
export function mayMarkReturned(status: ShipmentStatus, isBrand: boolean): Verdict {
  if (!isBrand) {
    return {
      ok: false,
      reason:
        'Only the brand can mark a product returned — it means they have it back, which nobody else can confirm.',
    };
  }
  if (NOT_SENT.includes(status)) {
    return { ok: false, reason: 'That shipment has not been sent yet, so nothing can come back.' };
  }
  if (status === ShipmentStatus.RETURNED) {
    return { ok: false, reason: 'This is already marked returned.' };
  }
  return { ok: true };
}

/**
 * What the platform owes the two of them once a shipment ends badly.
 *
 * A sentence, not a decision. `declaredValueMinor` is real money and the
 * platform has a dispute path that can move it; what it must not do is settle
 * that quietly from a status change, or leave a creator to guess whether they
 * are now expected to deliver work for a product that never came.
 */
export function outcomeNotice(status: ShipmentStatus, declaredValueMinor: bigint): string {
  const worth =
    declaredValueMinor > 0n
      ? ` The product was declared at ₹${(Number(declaredValueMinor) / 100).toLocaleString('en-IN')}.`
      : '';

  if (status === ShipmentStatus.LOST) {
    return (
      'Recorded as lost.' +
      worth +
      ' Nothing has been charged or refunded — if the deal cannot go ahead without the product, ' +
      'raise a dispute and staff will decide what happens to the money held.'
    );
  }
  return (
    'Recorded as returned.' +
    worth +
    ' This closes the shipment and changes nothing about the deal or the money held against it.'
  );
}
