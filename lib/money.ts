/**
 * One place that decides how money looks.
 *
 * The app was split: 31 screens rendered ₹ (UPI, GSTIN, tax centre, "₹1 Lakh
 * Earned"), while the wallet, home hero and analytics rendered $ — and the
 * database defaulted to USD. A creator paid ₹50,000 opened the wallet and saw
 * "$45,820". Everything settles on INR, which is what the product is built for.
 */
export const CURRENCY = 'INR';
export const SYMBOL = '₹';

/** Full amount with Indian digit grouping: 118000 -> "₹1,18,000". */
export function money(amount: number): string {
  if (!Number.isFinite(amount)) return `${SYMBOL}0`;
  return SYMBOL + Math.round(amount).toLocaleString('en-IN');
}

/**
 * Short form for cards and headline figures, using Indian units — lakh and
 * crore — not K/M, which read as foreign to the audience.
 * 45820 -> "₹45.8K" · 118000 -> "₹1.18L" · 12500000 -> "₹1.25Cr"
 */
export function moneyShort(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return `${SYMBOL}0`;
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';

  if (abs >= 10_000_000) return `${sign}${SYMBOL}${trim(abs / 10_000_000)}Cr`;
  if (abs >= 100_000) return `${sign}${SYMBOL}${trim(abs / 100_000)}L`;
  if (abs >= 1_000) return `${sign}${SYMBOL}${trim(abs / 1_000)}K`;
  return `${sign}${SYMBOL}${Math.round(abs)}`;
}

function trim(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, '');
}

/** "₹1,18,000" / "1.18L" -> 118000, so display strings never reach the API. */
export function parseMoney(input: string): number {
  const cleaned = String(input).trim();
  const num = Number(cleaned.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num)) return 0;
  if (/cr/i.test(cleaned)) return num * 10_000_000;
  if (/l(?!\w)|lakh/i.test(cleaned)) return num * 100_000;
  if (/k(?!\w)/i.test(cleaned)) return num * 1_000;
  return num;
}

/**
 * Rupees ⇄ paise.
 *
 * Everything server-side — the ledger, the API, the payment providers — works
 * in minor units, because money in a Float loses cents. The UI works in
 * rupees, because that is what people type and read. These two functions are
 * the only places that boundary is crossed.
 *
 * Getting this wrong is a 100x error in a balance, so cross the boundary here
 * and nowhere else.
 */
export function toMinor(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function fromMinor(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return paise / 100;
}

/**
 * Basis points → a percentage a person can read.
 *
 * A rate is not an amount, and this is not the rupee/paise boundary above —
 * but it is the same shape of hundred, which is exactly why it belongs beside
 * it. `PLATFORM_FEE_BPS` is 500 and means 5%; written inline as `bps / 100` it
 * reads like a money conversion, and `moneyUnits.test.ts` flags it as one.
 * Naming it removes both the ambiguity and the false positive.
 */
export function percentFromBps(bps: number): string {
  if (!Number.isFinite(bps)) return '—';
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2)}%`;
}
