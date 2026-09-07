# Tax withholdings

**Added:** 4 September 2026 · Migration `20260904090000_tax_withholdings`

Instilify pays Indian creators from an Indian platform, which makes it an
*e-commerce operator* under Income Tax s.194-O and makes its commission a
taxable supply under GST. Until this migration the ledger knew exactly one
deduction — the platform fee — and the release maths was built around that
being the only one.

---

## The invariant, widened

Before:

```
creatorAmount + platformFee = amount
```

After:

```
creatorAmount + platformFee + gstOnFee + tdsAmount = amount
```

`creatorAmount` is the **remainder**, never an independently computed figure.
That is what makes the identity exact rather than approximately true, and it is
what lets `ESCROW_HELD` still empty to zero when a deal completes. Every
component floors, so each rounding remainder falls to the creator — the same
direction `splitByBps` already used, for the same reason: neither Instilify nor
a tax accrual rounds its own share upward.

`money-invariants.ts` checks the widened form after the fact. The two new
movement kinds, `gst-accrual` and `tds-withheld`, are classified separately from
`completion-fee` on purpose: folding them together would make the fee check
compare a combined figure against `escrow.platformFee` and report every taxed
escrow as overcharged.

---

## Everything is off until the company is registered

**A deployment with no `PLATFORM_GSTIN` and no `PLATFORM_TAN` produces exactly
the split it produced before any of this existed.** That is the safety property
this design is built around, and `wallet.service.spec.ts` asserts it: the
existing fee-only tests pass unchanged against a `WithholdingService` reporting
zero rates.

This is not caution for its own sake. Deducting TDS without a TAN, or charging
GST without a GSTIN, takes money from a creator that cannot be deposited
anywhere or credited to anyone — a worse outcome than not deducting. So the
registrations gate the behaviour, `deploy-preflight.ts` warns on every deploy
that they are unset, and switching them on is a configuration change rather than
a release.

---

## Rates

| Situation | Rate | Why |
|---|---|---|
| No PAN on file | **5%** | The proviso to s.206AA(1), which substitutes five per cent for the usual twenty specifically under s.194-O. Not a penalty Instilify chooses — without a PAN the deduction cannot be credited to anybody, and deducting less leaves the deductor carrying the difference |
| Individual or HUF, PAN on file, year-to-date gross **including this deal** ≤ ₹5,00,000 | **0%** | The s.194-O threshold |
| Everyone else | **0.1%** | The s.194-O rate as cut by the Finance (No. 2) Act 2024, w.e.f. 1 October 2024 |
| GST on the commission | **18%** | Split CGST+SGST within the platform's state, IGST across a state line |

Two things here are easy to get wrong and are tested explicitly:

- **TDS is computed on the gross, not on `creatorAmount`.** The section taxes
  the sale; the commission Instilify deducts is not the creator's expense for
  this purpose. Computing it on the net under-deducts on every single deal.
- **The threshold is tested against the year including this deal.** Testing it
  against the year-to-date alone lets the deal that crosses the limit through
  untouched and starts deducting on the next one — so the largest deal of the
  year is the one that escapes.

---

## Snapshots, not lookups

`feeBps`, `gstBps` and `tdsBps` are all written onto the escrow at funding. A
rate change prices new deals and leaves running ones exactly as they were, and
an escrow can always explain its own price — to a creator asking why a deduction
was made, and to a return filed months later under a rate that has since moved.

`TdsRecord` follows the same rule. It is written when the escrow completes, in
the same transaction as the posting that creates the liability, and carries the
gross, the rate and the amount rather than deriving any of them at filing time.
A deduction already taken from someone must not be recomputed under rules that
did not apply to it.

Its `escrowId` is unique and the write is a `createMany ... skipDuplicates`, so
a replayed release cannot deduct the same creator twice — matching the ledger
posting, which is already idempotent on its key.

---

## The financial year is an Indian boundary

Every timestamp in the database is UTC. 1 April 00:00 IST is **31 March 18:30
UTC**, and the five and a half hours between those instants fall on the two days
an accountant looks at hardest. `financialYearRangeUtc` returns a half-open
range so a deal funded at the boundary belongs to exactly one year.

TDS quarters run April–June as Q1. Calendar quarters are off by one from these,
which is how a whole quarter of deductions gets filed against the wrong return.

---

## PAN storage

It was in `User.metadata` as an untyped JSON blob: unvalidated, unindexed, in
clear, beside forty unrelated keys. It is now `TaxProfile`, with the PAN
encrypted under `TAX_ENCRYPTION_KEY` using the same AES-256-GCM helper the TOTP
secrets use, and `panLast4` stored in clear so the app can show `•••••1234F` and
support can confirm which PAN is on file without decrypting a national
identifier.

`GET /tax` never returns the PAN. It returns the last four, and — deliberately —
**the rate the next deal will attract**. The difference between 0.1% and 5% is a
PAN, and a creator who learns that after a deal is funded cannot fix it: the
rate is snapshotted at funding and the shortfall has to be reclaimed in their
own return. Before funding, saying so costs nothing.

---

## Not built, on purpose

**GST TCS under s.52.** It applies only to GST-registered creators, and most
micro-creators are not registered. The withholding split is a list of components
precisely so this can be added without touching the escrow maths again.

**Challan deposit and 26Q filing.** `TdsRecord.depositedAt` and `challanNumber`
exist and nothing writes them yet. Deducting is the part that must be correct
from the first deal; depositing is a quarterly operational process that needs a
TAN and a bank account before any of it can be tested.
