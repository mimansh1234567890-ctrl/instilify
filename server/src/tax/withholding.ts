/**
 * What Instilify keeps back from a deal, and on whose behalf.
 *
 * Three amounts come out of a funded escrow before a creator sees anything, and
 * only one of them is Instilify's:
 *
 * - **the platform fee** — revenue, and the only part the company keeps;
 * - **GST on that fee** — collected from the payer and owed to the government,
 *   because the commission is a taxable service supplied by Instilify;
 * - **TDS on e-commerce payouts** — deducted from the creator's income and
 *   deposited against their PAN, because a marketplace that pays its
 *   participants is an *e-commerce operator* and is required to.
 *
 * ── WHICH STATUTE ──────────────────────────────────────────────────────
 *
 * The Income-tax Act, **2025** replaced the 1961 Act with effect from
 * **1 April 2026**, so FY 2026-27 onward is governed by the new one. It
 * renumbered essentially everything and consolidated the forty-odd scattered
 * TDS sections into a single s.393 with a table of payment codes.
 *
 * For this file:
 *
 * | what                   | now                                   | was (1961) |
 * |------------------------|---------------------------------------|------------|
 * | e-commerce TDS         | **s.393(1), Table Sl. No. 8(v)**      | s.194-O    |
 * | higher rate, no PAN    | **s.397(2)**                          | s.206AA    |
 * | return code            | Form 26Q, payment code **1035**       | —          |
 *
 * **The rates did not change.** The 2025 Act was a restatement, not a policy
 * change, and 0.1% / 5% / ₹5,00,000 all carry across intact. Only the citations
 * moved — which matters anyway, because anything user-facing that names
 * "s.194-O" is now naming a repealed provision.
 *
 * The old numbers are kept alongside each rate below: they are what a decade of
 * commentary, every CA, and the whole of 2020–2026 practice still says out
 * loud, and dropping them makes this code harder to check, not cleaner.
 *
 * The last two are liabilities. Booking them as revenue would overstate what
 * the company earned by precisely the amount it owes, which is the single worst
 * place for that error to sit — it looks like profit right up until the return
 * is filed.
 *
 * Everything here is a pure function of amounts and rates. Nothing reads the
 * clock, the database or the configuration, so the rules can be tested for what
 * they are — arithmetic with legal consequences — and the services above stay
 * responsible for deciding which rates apply.
 */

import { splitByBps } from '../common/money';

/**
 * The standard rate: **0.1%** of the gross amount credited.
 *
 * s.393(1), Table Sl. No. 8(v) of the Income-tax Act 2025 — formerly s.194-O of
 * the 1961 Act.
 *
 * It was 1% when the section was introduced and was cut to 0.1% by the Finance
 * (No. 2) Act 2024, with effect from 1 October 2024. The 2025 Act carried the
 * cut rate across unchanged. This file was written with
 * the old rate, which over-deducts by a factor of ten on every single deal —
 * the kind of error that reads as a rounding difference on one payment and is a
 * month of a creator's income across a year.
 *
 * "Gross" is the deal value, not what the creator takes home. The section taxes
 * the sale, and the commission Instilify deducts is not the creator's expense
 * for this purpose — so TDS is computed on `amount`, never on `creatorAmount`.
 * Computing it on the net is the other natural mistake here, and it
 * under-deducts on every single deal.
 */
export const TDS_194O_BPS = 10;

/**
 * The rate when no PAN is on file: **5%**.
 *
 * s.397(2) of the Income-tax Act 2025 — formerly the proviso to s.206AA(1).
 *
 * Not the twenty per cent most deductions attract. s.397(2) sets 5% where tax
 * is deducted under s.393(1) Table Sl. No. **8(ii) or 8(v)**, and e-commerce is
 * 8(v) — so the lower rate survived the rewrite along with the deduction it
 * attaches to. This file was written with the general 20%: four times too much,
 * taken from the creators least placed to argue about it, since the ones
 * without a PAN on file are usually the newest to the platform.
 *
 * It is still not a penalty Instilify chooses to levy: without a PAN the
 * deduction cannot be credited to anybody, so the law sets the rate higher and
 * the deductor carries the shortfall if it deducts less. A creator who supplies
 * a PAN before funding drops to 0.1%; one who supplies it afterwards has to
 * reclaim the difference in their own return, which is why the app should say
 * so well before a deal is funded.
 */
export const TDS_NO_PAN_BPS = 500;

/**
 * The threshold below which no TDS is deducted, in paise: ₹5,00,000.
 *
 * Available only to **resident individuals and HUFs**, and only when a PAN has
 * been given. Everyone else — companies, LLPs, firms — is deducted from the
 * first rupee with no threshold at all, which is what `isIndividualOrHuf`
 * exists to enforce. Getting that backwards under-deducts on every deal with an
 * incorporated creator.
 *
 * OPEN QUESTION FOR THE CA: the guidance says a resident may furnish **PAN or
 * Aadhaar** to claim this. `Deductee` models only `hasPan`, so a creator with
 * an Aadhaar and no PAN is currently deducted at 5%. If Aadhaar genuinely
 * suffices here, that is an over-deduction on the newest creators and the type
 * needs a second field. Deliberately NOT changed on a reading of secondary
 * sources — see docs/TAX.md.
 * It is a *financial year* figure covering the gross of everything credited to
 * that creator, so it is the caller's job to bring a year-to-date total —
 * getting that window wrong is how a creator crosses the threshold in March and
 * nothing is deducted.
 */
export const TDS_194O_EXEMPTION_LIMIT = 500_000_00n;

/** GST on the platform's commission: 18%. */
export const GST_ON_COMMISSION_BPS = 1_800;

/** What the deducting side needs to know about the person being paid. */
export type Deductee = {
  /** A PAN on file. Not whether it is *valid* — that is a separate check. */
  hasPan: boolean;
  /**
   * Whether the threshold is even available. Companies, firms and LLPs are
   * deducted from the first rupee; only individuals and HUFs get the ₹5,00,000.
   */
  isIndividualOrHuf: boolean;
  /**
   * Gross already credited to this creator in the current financial year, in
   * paise, **excluding** the deal being priced.
   */
  grossCreditedThisYear: bigint;
};

/**
 * The rate this deal attracts, in basis points.
 *
 * Order matters: the missing-PAN rate wins over the threshold. A creator with
 * no PAN is deducted at 5% from the first rupee, because the exemption is
 * conditional on having furnished one.
 */
export function tdsBpsFor(deductee: Deductee, gross: bigint): number {
  if (!deductee.hasPan) return TDS_NO_PAN_BPS;
  if (!deductee.isIndividualOrHuf) return TDS_194O_BPS;

  /**
   * The threshold is tested against the year *including* this deal.
   *
   * Testing it against the year-to-date alone lets the deal that crosses the
   * limit escape untouched, and the next one is then deducted while the larger
   * one was not. The limit is a point past which the creator is deducted, not
   * an allowance the deal is measured against.
   */
  if (deductee.grossCreditedThisYear + gross <= TDS_194O_EXEMPTION_LIMIT) return 0;
  return TDS_194O_BPS;
}

/** Every amount that comes out of a funded escrow, and what is left. */
export type Withholdings = {
  /** Instilify's revenue. */
  platformFee: bigint;
  /** GST on `platformFee`, owed to the government. */
  gstOnFee: bigint;
  /** TDS on the gross, owed to the government against the creator's PAN. */
  tds: bigint;
  /** What the creator is owed: gross less all three. */
  creatorAmount: bigint;
};

export type WithholdingRates = {
  feeBps: number;
  gstBps: number;
  tdsBps: number;
};

/**
 * Splits a funded amount into its four parts.
 *
 * The four sum to `gross` exactly, by construction rather than by rounding
 * luck: `creatorAmount` is the remainder rather than a fifth computed figure.
 * That is what keeps `ESCROW_HELD` emptying to zero when a deal completes, and
 * what `money-invariants.ts` checks after the fact.
 *
 * Each component floors, so every rounding remainder falls to the creator. The
 * direction is deliberate and matches `splitByBps`: neither Instilify nor the
 * tax accrual ever rounds its own share upward.
 */
export function splitWithholdings(gross: bigint, rates: WithholdingRates): Withholdings {
  if (gross < 0n) throw new Error('Cannot withhold from a negative amount');

  const { fee: platformFee } = splitByBps(gross, rates.feeBps);
  const { fee: gstOnFee } = splitByBps(platformFee, rates.gstBps);
  const { fee: tds } = splitByBps(gross, rates.tdsBps);

  const creatorAmount = gross - platformFee - gstOnFee - tds;

  /**
   * A deal cannot cost the creator money.
   *
   * Unreachable at any sane configuration — the worst case is 5% TDS on top of
   * a 30% capped fee — but the rates are configurable and this is the last
   * place the arithmetic is still recoverable. Failing here is a refused
   * funding; failing later is a negative balance in a ledger.
   */
  if (creatorAmount < 0n) {
    throw new Error(
      `Withholdings (${platformFee + gstOnFee + tds}) exceed the deal value (${gross})`,
    );
  }

  return { platformFee, gstOnFee, tds, creatorAmount };
}

/** How a GST amount divides between the two governments that share it. */
export type GstComponents = { cgst: bigint; sgst: bigint; igst: bigint };

/**
 * Splits GST by place of supply.
 *
 * Supply within the platform's own state is Central + State GST, half each;
 * supply across a state line is a single Integrated GST. The total is identical
 * either way — this decides which return it lands on, not how much is owed, and
 * getting it wrong is a filing correction rather than a money error.
 *
 * An unknown counterparty state is treated as inter-state. Guessing "same
 * state" would be the wrong way to be wrong: it splits a liability across two
 * returns that never claimed it.
 */
export function gstComponents(
  gst: bigint,
  platformStateCode: string,
  counterpartyStateCode: string | null,
): GstComponents {
  const intraState =
    counterpartyStateCode !== null &&
    counterpartyStateCode.trim() !== '' &&
    counterpartyStateCode.trim() === platformStateCode.trim();

  if (!intraState) return { cgst: 0n, sgst: 0n, igst: gst };

  // The odd paisa goes to CGST. Both halves are owed to the same collector on
  // the same return, so the choice is arbitrary — but it has to be *made*, or
  // the two halves stop summing to the total.
  const half = gst / 2n;
  return { cgst: gst - half, sgst: half, igst: 0n };
}

/**
 * The Indian financial year containing a date, as it appears on a return:
 * "2026-27". April to March, so January 2027 belongs to 2026-27.
 */
export function financialYearOf(date: Date): string {
  const year = date.getUTCFullYear();
  const startYear = date.getUTCMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/**
 * The TDS return quarter containing a date: Q1 is April–June.
 *
 * Calendar quarters are off by one from these, which is exactly the kind of
 * mistake that files a whole quarter of deductions against the wrong return.
 */
export function quarterOf(date: Date): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  const month = date.getUTCMonth();
  if (month >= 3 && month <= 5) return 'Q1';
  if (month >= 6 && month <= 8) return 'Q2';
  if (month >= 9 && month <= 11) return 'Q3';
  return 'Q4';
}

/**
 * India is UTC+5:30, and the financial year is an Indian boundary.
 *
 * Every timestamp in this database is UTC, so "1 April" as a tax year start is
 * 31 March 18:30 UTC. Computing the boundary in UTC puts five and a half hours
 * of deals in the wrong year — a small window, but it falls on the two days an
 * accountant looks at hardest.
 */
const IST_OFFSET_MINUTES = 5 * 60 + 30;

/**
 * The UTC half-open range `[start, end)` of the financial year containing an
 * instant. Half-open so a deal funded at the boundary belongs to exactly one
 * year rather than to both or neither.
 */
export function financialYearRangeUtc(at: Date): { start: Date; end: Date } {
  const ist = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
  const startYear = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;

  // 1 April 00:00 IST, expressed in UTC.
  const toUtc = (year: number) =>
    new Date(Date.UTC(year, 3, 1, 0, 0, 0) - IST_OFFSET_MINUTES * 60_000);

  return { start: toUtc(startYear), end: toUtc(startYear + 1) };
}

/**
 * The UTC half-open range `[start, end)` of an Indian **calendar** year.
 *
 * The financial year above is the one tax cares about; a year-in-review is the
 * ordinary one. Both need the same correction, and it lives here because this
 * is where the knowledge that India's day does not begin at midnight UTC is
 * already written down.
 *
 * Half-open for the same reason: a deal released at the boundary belongs to
 * exactly one year rather than to both or neither. A closed interval ending at
 * `23:59:59` — which is what a hand-built year usually is — silently drops
 * anything that happened in the last second of it.
 */
export function calendarYearRangeUtc(year: number): { start: Date; end: Date } {
  const toUtc = (y: number) =>
    new Date(Date.UTC(y, 0, 1, 0, 0, 0) - IST_OFFSET_MINUTES * 60_000);
  return { start: toUtc(year), end: toUtc(year + 1) };
}

/** The same year as it is written on a return, for an instant. */
export function financialYearLabelUtc(at: Date): string {
  return financialYearOf(new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000));
}

/** The same, for the TDS quarter. */
export function quarterLabelUtc(at: Date): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  return quarterOf(new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000));
}

/**
 * The return a deduction belongs on, anchored to when it was actually withheld.
 *
 * ── Why not simply "now" ───────────────────────────────────────────────
 *
 * All three write sites — a completed release, a cancellation, a dispute award
 * — used the clock at the moment they ran, and none of those is when the money
 * was withheld. An escrow withholds at **funding**: `creatorAmount` is already
 * net of the deduction from that instant, and the rate that produced it was
 * chosen against the creator's year-to-date measured on `fundedAt`.
 *
 * Using the settlement clock instead put the two on different calendars. A deal
 * funded on 20 March and released on 5 April was priced against one financial
 * year's threshold and filed against the next one's return — where the ₹5,00,000
 * limit starts again at zero, so the deduction appears without a threshold that
 * explains it and the year it belonged to is missing it.
 *
 * `fundedAt` is null only on a `PENDING_PAYMENT` escrow, which has withheld
 * nothing and can reach none of these paths. The fallback is there so the type
 * is honest, not because it is expected to be used.
 */
export function deductionPeriodOf(
  fundedAt: Date | null | undefined,
  fallback: Date,
): { financialYear: string; quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4' } {
  const at = fundedAt ?? fallback;
  return { financialYear: financialYearLabelUtc(at), quarter: quarterLabelUtc(at) };
}
