import { isOverdue } from '@/lib/dates';

/**
 * Whether an invoice is late — worked out, not looked up.
 *
 * `InvoiceStatus.OVERDUE` exists in the schema and nothing on the server ever
 * writes it: no scheduler, no transition, no handler. So an invoice that
 * genuinely passes its due date stays SENT for ever, and the Overdue filter on
 * the invoices screen can only ever match a row somebody set by hand.
 *
 * Which is exactly what had happened. The demo invoice hand-set to OVERDUE
 * carried a due date three weeks away, and the screen printed "Overdue" beside
 * "Due 16 Sept" on the 26th of August — a badge and a date on the same card
 * contradicting each other.
 *
 * Whether an unpaid invoice is late is a question its due date already
 * answers, so the column is not consulted for it. Same reasoning as
 * `checkProfileComplete` in lib/auth: a second stored answer to a question the
 * data already settles is the thing worth avoiding, not the thing missing.
 */
export type InvoiceStatusName = 'DRAFT' | 'SENT' | 'PAID' | 'OVERDUE' | 'CANCELLED';

export function invoiceStatus(
  input: { status?: string | null; dueDate?: string | number | Date | null },
  now?: Date,
): InvoiceStatusName {
  const stored = (input.status as InvoiceStatusName) ?? 'DRAFT';
  const late = isOverdue(input.dueDate, now);
  if (stored === 'SENT' && late) return 'OVERDUE';
  // A stored OVERDUE whose due date has not arrived is a contradiction, and
  // the date is the half that can be checked.
  if (stored === 'OVERDUE' && !late) return 'SENT';
  return stored;
}
