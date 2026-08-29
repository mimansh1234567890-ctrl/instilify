import { fromMinor, money } from './money';

/**
 * What the money on an escrow row is actually doing.
 *
 * The row read `${money(heldMinor)} still held` for every escrow, and
 * `heldMinor` is `creatorAmount - releasedAmount` — a figure that exists
 * whether or not the brand has ever paid. So an escrow sitting at
 * PENDING_PAYMENT, where nothing has been received and nothing is being held,
 * announced "₹5,700 still held" directly beneath the badge reading "Awaiting
 * payment". Measured on a real unpaid escrow, not hypothetically.
 *
 * The summary tile above the list already got this right — it sums only FUNDED
 * and PARTIAL_RELEASE — which is what made the row's version so easy to miss:
 * the two figures disagreed and only the small one was wrong.
 *
 * A fully released escrow had the mirror problem: `heldMinor` is zero by
 * definition once everything is paid out, so the row said "₹0 still held"
 * about a deal that had paid the creator in full.
 */
export function holdingLine(
  status: string,
  heldMinor: number,
  releasedMinor: number,
  openDispute?: string | null,
): string {
  if (openDispute) return 'Dispute open';

  switch (status) {
    case 'PENDING_PAYMENT':
      // Nothing has arrived, so nothing is held. The amount is what the brand
      // has agreed to pay, which is worth naming — it just is not a holding.
      return `${money(fromMinor(heldMinor))} once the payment arrives`;
    case 'RELEASED':
      return `${money(fromMinor(releasedMinor))} released`;
    case 'REFUNDED':
      return `${money(fromMinor(releasedMinor))} returned to the brand`;
    case 'PARTIAL_RELEASE':
      return `${money(fromMinor(releasedMinor))} released, ${money(fromMinor(heldMinor))} still held`;
    default:
      return `${money(fromMinor(heldMinor))} still held`;
  }
}
