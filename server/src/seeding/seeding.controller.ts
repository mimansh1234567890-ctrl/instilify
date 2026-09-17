import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Length, Matches, Min } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ShippingService } from './shipping.service';

class AddressDto {
  @IsString() @Length(1, 120) name!: string;
  @IsString() @Length(1, 200) line1!: string;
  @IsOptional() @IsString() @Length(0, 200) line2?: string;
  @IsString() @Length(1, 100) city!: string;
  @IsString() @Length(1, 100) state!: string;
  @IsString() @Length(3, 12) postalCode!: string;
  @IsString() @Length(5, 20) phone!: string;
  @IsOptional() @IsString() @Length(2, 2) country?: string;
}

class RequestShipmentDto {
  @IsString() @IsNotEmpty() creatorId!: string;
  @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsString() @Length(0, 1000) description?: string;
  /*
   * A string so a large paise figure survives JSON, and digits only so
   * `BigInt()` cannot throw on it. It was any string at all, and `BigInt('abc')`
   * raises a SyntaxError — a mistyped declared value answered 500. Fifteen
   * digits is ten thousand crore, past anything anyone ships in a parcel.
   */
  @IsOptional() @IsString() @Matches(/^\d{1,15}$/, { message: 'declaredValueMinor must be a whole number of paise' })
  declaredValueMinor?: string;
  @IsOptional() @IsInt() @Min(1) quantity?: number;
}

class ProvideAddressDto {
  @IsString() @IsNotEmpty() addressId!: string;
}

class LostDto {
  /** What happened, in the reporter's words. Read by the other party. */
  @IsString() @Length(3, 500) reason!: string;
}

class ReturnedDto {
  @IsOptional() @IsString() @Length(0, 500) notes?: string;
}

class ShippedDto {
  @IsString() @Length(1, 100) carrier!: string;
  @IsString() @Length(1, 100) trackingNumber!: string;
  @IsOptional() @IsString() @Length(0, 500) trackingUrl?: string;
}

class ConfirmDto {
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

function caller(req: Request) {
  return (req as unknown as { user: { id: string } }).user.id;
}

/**
 * Product seeding: getting a thing to a creator, and knowing it arrived.
 *
 * Addresses are encrypted at rest and are only ever returned to the two
 * parties to a shipment. A list never carries one — it is decrypted for one
 * shipment, opened by somebody who has a reason to open it.
 */
@ApiTags('seeding')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('seeding')
export class SeedingController {
  constructor(private shipping: ShippingService) {}

  // ── A creator's addresses ───────────────────────────────────────────

  @Get('addresses')
  @ApiOperation({ summary: 'The addresses on this account' })
  list(@Req() req: Request) {
    return this.shipping.listAddresses(caller(req));
  }

  @Post('addresses')
  add(@Req() req: Request, @Body() body: AddressDto) {
    return this.shipping.addAddress(caller(req), body);
  }

  @Post('addresses/:id/default')
  setDefault(@Req() req: Request, @Param('id') id: string) {
    return this.shipping.setDefault(caller(req), id);
  }

  @Delete('addresses/:id')
  @ApiOperation({
    summary: 'Remove an address',
    description:
      'Soft-deleted. Shipments hold their own copy of where they went, so past deliveries stay readable.',
  })
  remove(@Req() req: Request, @Param('id') id: string) {
    return this.shipping.removeAddress(caller(req), id);
  }

  // ── Shipments ───────────────────────────────────────────────────────

  @Post('campaigns/:campaignId/shipments')
  // BRAND only: sending a product is the paying side of a deal. See the note
  // on `OrganizationsController` for why AGENCY grants nothing anywhere.
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Ask a creator where to send a product' })
  request(
    @Param('campaignId') campaignId: string,
    @Req() req: Request,
    @Body() body: RequestShipmentDto,
  ) {
    return this.shipping.requestAddress(campaignId, caller(req), body.creatorId, {
      name: body.name,
      description: body.description,
      declaredValueMinor:
        body.declaredValueMinor != null ? BigInt(body.declaredValueMinor) : undefined,
      quantity: body.quantity,
    });
  }

  /**
   * Reported missing, by either party.
   *
   * Both, because each knows something the other cannot: the creator that
   * nothing arrived, the brand what the courier said. Not `@Roles(BRAND)` for
   * that reason — a creator watching a parcel they know is gone stay "shipped"
   * is the state this closes.
   */
  @Post('shipments/:id/lost')
  @ApiOperation({
    summary: 'Report that a product never arrived',
    description:
      'Either party. Moves no money — if the deal cannot go ahead without the product, raise a dispute.',
  })
  reportLost(@Param('id') id: string, @Req() req: Request, @Body() body: LostDto) {
    return this.shipping.reportLost(id, caller(req), body.reason);
  }

  /**
   * Marked as back with the brand.
   *
   * Guarded in the service rather than by `@Roles(BRAND)`, so a creator gets
   * the sentence explaining why it is not theirs to say instead of a bare 403.
   */
  @Post('shipments/:id/returned')
  @ApiOperation({
    summary: 'Mark a product as back with you',
    description: 'The brand only — it means you physically have it.',
  })
  markReturned(@Param('id') id: string, @Req() req: Request, @Body() body: ReturnedDto) {
    return this.shipping.markReturned(id, caller(req), body.notes ?? '');
  }

  @Post('shipments/:id/address')
  @ApiOperation({ summary: 'Answer with one of your addresses' })
  provide(@Param('id') id: string, @Req() req: Request, @Body() body: ProvideAddressDto) {
    return this.shipping.provideAddress(id, caller(req), body.addressId);
  }

  @Post('shipments/:id/shipped')
  // BRAND only: sending a product is the paying side of a deal. See the note
  // on `OrganizationsController` for why AGENCY grants nothing anywhere.
  @Roles(UserRole.BRAND)
  shipped(@Param('id') id: string, @Req() req: Request, @Body() body: ShippedDto) {
    return this.shipping.markShipped(
      id, caller(req), body.carrier, body.trackingNumber, body.trackingUrl ?? '',
    );
  }

  @Post('shipments/:id/confirm')
  @ApiOperation({
    summary: 'Confirm it arrived',
    description:
      'The creator saying so, which is recorded separately from a carrier saying so — the two disagree often enough to matter.',
  })
  confirm(@Param('id') id: string, @Req() req: Request, @Body() body: ConfirmDto) {
    return this.shipping.confirmReceipt(id, caller(req), body.notes ?? '');
  }

  @Get('shipments/:id')
  get(@Param('id') id: string, @Req() req: Request) {
    return this.shipping.getShipment(id, caller(req));
  }

  @Get('shipments')
  mine(@Req() req: Request, @Query('as') as?: string) {
    return this.shipping.listShipments(caller(req), as === 'brand' ? 'brand' : 'creator');
  }
}
