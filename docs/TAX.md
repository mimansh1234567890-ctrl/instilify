# Tax withholdings

**Added:** 4 September 2026 · Migration `20260904090000_tax_withholdings`

Instilify pays Indian creators from an Indian platform, which makes it an
*e-commerce operator* required to deduct TDS on what it credits them, and makes
its commission a taxable supply under GST. Until this migration the ledger knew exactly one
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

---

# For the CA: what to confirm

**Nothing in this section has been signed off by anybody qualified.** It was
assembled from the statute and from secondary commentary, and it is written to
be checkable in a few minutes rather than to be trusted. Every figure below is
already live in `server/src/tax/withholding.ts`, so a wrong one is being
deducted from real creators on every deal.

## Which Act applies

The **Income-tax Act, 2025** replaced the 1961 Act with effect from
**1 April 2026**. FY 2026-27 — the year we are in — is the first governed by it.
It renumbered essentially everything and folded the forty-odd scattered TDS
sections into a single **s.393** with a table of payment codes.

| what | now (2025 Act) | was (1961 Act) |
|---|---|---|
| e-commerce TDS | **s.393(1), Table Sl. No. 8(v)** | s.194-O |
| higher rate where no PAN | **s.397(2)** | s.206AA |
| TDS return | Form 26Q, payment code **1035** | — |

Understanding is that the rewrite was a restatement, not a policy change, and
the rates carried across intact. **Q1: is that right, and are 8(v) / 397(2) /
code 1035 the correct references for a creator marketplace?**

## The four numbers, and where each came from

| constant | value | basis |
|---|---|---|
| `TDS_194O_BPS` | **0.1%** | cut from 1% by the Finance (No. 2) Act 2024 w.e.f. 1 Oct 2024; carried into s.393(1) Table 8(v) |
| `TDS_NO_PAN_BPS` | **5%** | s.397(2) sets 5% where deduction is under Table **8(ii) or 8(v)** — not the general 20% |
| `TDS_194O_EXEMPTION_LIMIT` | **₹5,00,000** | per financial year, **resident individuals and HUFs only** |
| `GST_ON_COMMISSION_BPS` | **18%** | GST on the platform's commission |

**Both TDS rates were wrong when this code was first written** — 1% and 20%,
i.e. ten times and four times too much. They were corrected before anything
shipped. That is the reason this brief exists: two independent errors in four
numbers is not a run of bad luck, it is a signal that nobody qualified had
looked. **Q2: are all four now correct?**

## What the code does with them

1. **No PAN beats the threshold.** A creator with no PAN is deducted 5% from the
   first rupee, because the exemption is conditional on having furnished one.
2. **The threshold is individual/HUF only.** Companies, LLPs and firms are
   deducted from the first rupee — `isIndividualOrHuf` enforces this. Getting it
   backwards would under-deduct on every deal with an incorporated creator.
3. **The threshold is tested INCLUDING the current deal.** Testing year-to-date
   alone would let the deal that crosses ₹5,00,000 escape untouched while the
   next, smaller one is deducted.
4. **TDS is computed on GROSS, not on what the creator takes home.** The
   commission we deduct is not the creator's expense for this purpose. Computing
   on the net under-deducts on every deal.
5. **The financial year is 1 April – 31 March IST**, which is 31 March 18:30 UTC
   — the boundary is stored that way in `financialYearRangeUtc()`.

**Q3: is each of those five readings correct?**

## Two things deliberately left alone

**Aadhaar in place of PAN.** Commentary says a resident may furnish **PAN or
Aadhaar** to claim the ₹5,00,000 threshold. The code models only `hasPan`, so a
creator with an Aadhaar and no PAN is deducted at 5% today. If Aadhaar suffices,
that is an over-deduction falling on the newest creators — the ones least able
to chase a refund. **This was not changed on a reading of secondary sources.
Q4: does Aadhaar suffice here, and if so for the threshold only or for the rate
as well?**

**Both taxes are switched off until configured.** `withholding.service.ts`
returns zero for TDS unless `PLATFORM_TAN` is set and zero for GST unless
`PLATFORM_GSTIN` is set. Deducting tax without a TAN to deposit it against
would be worse than not deducting: the money leaves the creator and cannot be
credited to anyone. **Q5: is refusing to deduct the right default before
registration, or does the obligation bite from the first transaction regardless?**

## Sources this was built from

Secondary commentary, not the bare Act — which is exactly why it needs
confirming:

- [Section 194-O — ClearTax](https://cleartax.in/s/section-194o)
- [TDS on e-commerce under s.393(1) — TDSMAN](https://blog.tdsman.com/2026/07/tds-on-e-commerce-transactions-section-3931-194o/)
- [Higher rate for non-furnishing of PAN, s.397(2) — TDSMAN](https://blog.tdsman.com/2026/05/higher-rate-of-tds-for-non-furnishing-of-pan-section-3972-206aa-206cc/)
- [s.393 — India Briefing](https://www.india-briefing.com/news/section-393-income-tax-act-2025-tds-rules-rates-compliance-guide-44450.html/)
- [2025 vs 1961 section mapping — Taxonation](https://taxonation.com/show-detail-article/279744/income-tax-act-2025-vs-1961-the-complete-section-mapping-guide)
- [Structural changes and TDS compliance — TaxGuru](https://taxguru.in/income-tax/income-tax-act-2025-structural-tds-compliance-guide.html)

## If an answer comes back different

Change the constant in `server/src/tax/withholding.ts` and nothing else. Every
figure in the app derives from those four, `server/src/tax/__tests__/` covers
the arithmetic, and the ledger invariant
(`creatorAmount + platformFee + gstOnFee + tdsAmount = amount`) will fail loudly
if a change breaks reconciliation.
