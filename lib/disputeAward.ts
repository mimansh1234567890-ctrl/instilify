/**
 * Splitting the money frozen behind a dispute.
 *
 * The server rejects an award that does not dispose of exactly what is still
 * held, and until now the dispute payload carried no amount — so the only way
 * to learn the figure was to submit a wrong split and read the refusal. Staff
 * were being asked to divide a number they had not been shown.
 *
 * Kept out of the screen because it is the part that must not be wrong, and a
 * rounding mistake here sends the wrong amount to a real person.
 */

export type Award = {
  /** Paise still held: funded, less anything already released. */
  heldMinor: number;
  /** What the operator typed, in rupees, as typed. */
  toCreator: string;
  toBrand: string;
};

export type AwardCheck = {
  /** Paise the split accounts for. */
  assignedMinor: number;
  /** Positive when money is unassigned, negative when the split overshoots. */
  remainderMinor: number;
  balances: boolean;
  /** What to tell the operator, in their terms. Never a bare number. */
  message: string;
};

/**
 * Rupees to paise, without floating point.
 *
 * `Math.round(12.35 * 100)` is 1235 here but the same expression on other
 * values lands a paisa out, and a paisa out is the difference between an award
 * the server accepts and one it refuses. Parsing the string keeps it exact.
 */
export function toPaise(input: string): number {
  const t = (input ?? '').trim();
  if (t === '') return 0;
  if (!/^\d*\.?\d*$/.test(t)) return NaN;
  const [whole, frac = ''] = t.split('.');
  // More than two decimal places is not a rupee amount anyone can pay.
  if (frac.length > 2) return NaN;
  const paise = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  return Number.isFinite(paise) ? paise : NaN;
}

export function checkAward({ heldMinor, toCreator, toBrand }: Award): AwardCheck {
  const c = toPaise(toCreator);
  const b = toPaise(toBrand);

  if (Number.isNaN(c) || Number.isNaN(b)) {
    return {
      assignedMinor: NaN,
      remainderMinor: NaN,
      balances: false,
      message: 'Enter both amounts in rupees, to at most two decimal places.',
    };
  }

  const assigned = c + b;
  const remainder = heldMinor - assigned;

  if (remainder === 0) {
    return { assignedMinor: assigned, remainderMinor: 0, balances: true, message: 'Adds up exactly.' };
  }

  const rupees = (p: number) => `₹${(Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: Math.abs(p) % 100 ? 2 : 0 })}`;

  return {
    assignedMinor: assigned,
    remainderMinor: remainder,
    balances: false,
    message:
      remainder > 0
        ? `${rupees(remainder)} of what is held is still unassigned.`
        : `${rupees(remainder)} more than is held.`,
  };
}
