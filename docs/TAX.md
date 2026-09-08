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

`TdsRecord` follows the same rule. It is written when the escrow **settles**, in
the same transaction as the posting that creates the liability, and carries the
gross, the rate and the amount rather than deriving any of them at filing time.
A deduction already taken from someone must not be recomputed under rules that
did not apply to it.

Its `escrowId` is unique — enforced by a foreign key to `Escrow` since
`20260907040000_tds_record_escrow_fk`, `ON DELETE RESTRICT`, because a deduction
reported to the department must not be able to lose the deal that explains it —
and every write is a `createMany ... skipDuplicates`, so a replay cannot deduct
the same creator twice. That matches the ledger posting beside it, which is
already idempotent on its key.

---

## An escrow settles three ways, and all three withhold

A release is the ordinary one. It is not the only one, and for a while it was
the only one that withheld anything — the other two paid the government's money
to whoever was standing there.

**Cancellation.** `splitOnCancellation` divides the hold in proportion to the
work that was actually paid for: `releasedAmount / creatorAmount`, applied
uniformly to the fee, the GST on it and the TDS. Its refund was
`amount − releasedAmount − feeEarned`, written when the fee was the only
withholding, so once GST and TDS joined `amount` both fell into the refund. On a
₹1,00,000 deal cancelled at the halfway point the brand was handed ₹50,500
instead of ₹50,000, and the extra ₹500 was TDS already deducted from the creator
plus GST on commission already earned. Nothing caught it: the legs still summed
to `amount`, so `reconciles()` passed and the ledger balanced.

One proportion for all three legs is what makes a cancellation after a *full*
release settle identically to a completion — each leg lands on its snapshot and
the refund is exactly zero. A deal cancelled with nothing released earns and
owes nothing.

**Dispute.** Staff award the whole remaining hold, which is why a disputed deal
earns Instilify nothing: the fee is inside the hold and is given away with the
rest, and no commission means no GST is owed either. The s.194-O deduction is
the one part of that hold that was never the platform's to waive — it came out
of the creator's own money at funding — so `withholdOnDisputeAward` takes it out
of the creator's share before the payout posts, under two ceilings:

- never more than `escrow.tdsAmount`, because a deduction has to be explainable
  by the rate the deal was funded under, and an award carries the forfeited fee
  and GST with it and can otherwise exceed the snapshot;
- never more than is actually moving. A creator released ₹47,000 and then
  awarded nothing leaves a real shortfall that cannot be collected here; the
  function reports `capped` and the service logs it rather than going negative.

The award still disposes of the whole hold — `creatorReceives + tdsWithheld` is
exactly what staff awarded — so nothing is stranded either way.

---

## A deduction is filed under the year it was withheld in

`TdsRecord.financialYear` and `quarter` come from `deductionPeriodOf`, which
anchors on **`escrow.fundedAt`** and not on the clock at settlement.

An escrow withholds at funding: `creatorAmount` is already net from that
instant, and the rate that produced it was chosen against a year-to-date
measured on `fundedAt`. All three settlement paths originally stamped
`new Date()`, which put the threshold and the record on different calendars — a
deal funded on 20 March and released on 5 April was priced against one year's
₹5,00,000 and filed against the next year's, where the limit starts again at
zero. The deduction then appears on a return with no threshold that explains it,
and the year it belonged to is missing it.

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
**the rate that applies once a deduction is due**, alongside `thresholdRemaining`
and `deductingNow`. The difference between 0.1% and 5% is a PAN, and a creator
who learns that after a deal is funded cannot fix it: the rate is snapshotted at
funding and the shortfall has to be reclaimed in their own return. Before
funding, saying so costs nothing.

Three fields rather than one because one could not answer the question. It used
to ask `tdsBpsFor(deductee, 0n)` — the rate a *zero-rupee* deal attracts, which
is zero for anybody still under the limit however close to it they are — so a
creator ₹4,90,000 into the year was shown "0%" and then deducted on their next
₹50,000 deal, which is the exact surprise the field exists to prevent.

`GET /tax/tds` is the creator's side of Form 26AS, read from `TdsRecord` and
never recomputed. It reports **deducted** and **deposited** separately: only the
deposited part can be claimed, and the rest is money Instilify is holding and
owes. The Tax Center shows the split and every individual deduction; the section
is hidden entirely when there are none, because "TDS ₹0" is a claim about
someone's taxes.

---

## Not built, on purpose

**GST TCS under s.52.** It applies only to GST-registered creators, and most
micro-creators are not registered. The withholding split is a list of components
precisely so this can be added without touching the escrow maths again.

**Challan deposit and 26Q filing.** `TdsRecord.depositedAt` and `challanNumber`
exist and nothing writes them yet. Deducting is the part that must be correct
from the first deal; depositing is a quarterly operational process that needs a
TAN and a bank account before any of it can be tested.

**Repricing a year that crosses the threshold.** The rate is chosen when a deal
is funded, against escrows a webhook has already confirmed — a `PENDING_PAYMENT`
row is an intention, and counting one would deduct on the strength of a deal
that never funded. That leaves a gap: six deals funded in the same few minutes
each price against a year-to-date of zero and confirm to ₹6,00,000 with nothing
deducted. And in the slow sequential case only the crossing deal is deducted,
which may or may not be what s.194-O wants of the earlier ₹5,00,000.

Both are questions for an accountant, so the pricing is left alone and the
shortfall is **reported** instead: `IntegrityService.thresholdCrossings` raises a
`tds-under-threshold` WARNING per creator per year. A warning rather than a
critical — no money is missing from the ledger and nothing is stranded; it is a
debt to the department that the books do not yet show, and it carries interest.
