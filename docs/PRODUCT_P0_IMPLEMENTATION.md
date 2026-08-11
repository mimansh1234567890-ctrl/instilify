# Instilify — Product Audit P0 Implementation

**Date:** 11 August 2026 · **Against:** `docs/PRODUCT_COMPLETENESS_AUDIT.md` §6, P0
**Verification:** 400 unit tests (was 327) · 13 e2e · 31 live checks against a
running server with real Postgres and Redis, re-run against the built container
image

This records what was built for the three P0 items, how each was verified, and
what is still not true. Nothing here was marked done on the strength of the code
compiling.

---

## What the audit said was wrong

Three objects described one deal and none of them agreed:

- Price was negotiated in chat, so the number the two sides agreed on never
  reached the escrow. `fundEscrow` took whatever the brand typed.
- Escrow, milestones and campaign status were independent. Money could be
  released with every milestone unapproved; a campaign could be marked
  COMPLETED with a creator still unpaid and a dispute still open.
- `Milestone.deliverableUrl` was a single column, so a resubmission destroyed
  the evidence of the first submission — the one thing a dispute needs.

---

## 1 · Negotiation is an object

`Offer` rows on a `CampaignApplication`, with an author, an amount in paise and
a status. Either party may open one, either may counter.

| Rule | Where |
|---|---|
| Countering supersedes the live offer in the same transaction | `offers.service.ts` `propose` |
| Therefore exactly one offer is ever PENDING | conditional `updateMany` on PENDING |
| Nobody can accept their own offer | `accept` |
| Accepting writes `agreedAmount` on the application | `accept`, same transaction |
| A non-party gets 404, not 403 | `loadApplication` — matches contracts and disputes |

Routes: `GET/POST /applications/:id/offers`, `POST /offers/:id/accept|reject|withdraw`.

**Concurrency.** `accept` claims the offer with a conditional `updateMany` on
`status: PENDING`. If a counter landed between the read and the write, the claim
matches nothing and the accept fails rather than agreeing a superseded price.

## 2 · The deal reconciles

Six rules, each one joining two objects that previously ignored each other:

| Rule | Refuses | Where |
|---|---|---|
| Escrow cannot underfund the agreed price | funding below `agreedAmount` | `wallet.service.ts` `fundEscrow` |
| Money follows accepted work | release with no APPROVED milestone | `releaseEscrow` |
| A settled escrow closes the work it paid for | — (marks APPROVED → PAID) | `releaseEscrow` |
| A campaign cannot end while it owes money | COMPLETED/CANCELLED/ARCHIVED with held escrow or an open dispute | `campaigns.service.ts` `assertSettled` |
| Milestones must add up to the campaign | a milestone overrunning `budgetTotal` | `addMilestone` |
| The contract states the agreed price | a total contradicting `agreedAmount`, on create *and* edit | `contracts.service.ts` `assertMatchesAgreedPrice` |

**Two deliberate scope limits, both because the alternative strands money:**

- The release gate applies only to campaigns that *have* milestones. A one-shot
  deal has none, and requiring a milestone that will never exist would trap the
  escrow with no way to pay the creator.
- Funding *above* the agreed price is allowed. A brand may pay more than it
  promised; only paying less is a contradiction.

`MilestoneStatus.PAID` was previously unreachable — `markPaid` exists but no
route calls it — so every delivered milestone stayed APPROVED forever. A fully
settled escrow now closes them, conditional on APPROVED so it cannot run twice.

## 3 · Deliverables are versioned

`MilestoneDeliverable` rows: `(milestoneId, version, url, submittedById)`.
`submit` writes a new version instead of overwriting, in the same transaction as
the status move. `Milestone.deliverableUrl` is still written and now points at
the latest version, so existing readers keep working.

`GET /milestones/:id/deliverables` returns the history, newest first, to the two
parties and 404 to anyone else.

The migration backfills every existing `deliverableUrl` as version 1, so no
history was invented and none was lost.

---

## Verification

**Unit — 400 passing, up from 327.** 73 new tests covering the offer state
machine, all six reconciliation rules, version numbering, and the contract
ownership check. The tests assert the *refusals* move nothing, not merely that
they throw.

**Live — 31 checks, all passing,** against the running API, then re-run against
the rebuilt container image so the verified build is the one that ships.
Selected results:

```
PASS  nobody can accept their own offer — HTTP 400
PASS  the superseded offer can no longer be accepted — HTTP 400
PASS  exactly one live offer exists — 1 PENDING
PASS  escrow cannot be funded below the agreed price
      — HTTP 400: The agreed price is 3000; fund at least that
PASS  milestones cannot overrun the campaign budget
      — HTTP 400: Only 5000 of this campaign's budget is unallocated
PASS  money cannot be released before any work is approved
      — HTTP 400: Approve a milestone before releasing
PASS  the refused release moved nothing — released=0 status=FUNDED
PASS  the first submission survived the second — 2 versions: v1, v2
PASS  an outsider cannot read the version history — HTTP 404
PASS  the campaign cannot be closed while escrow still holds money
      — HTTP 400: This campaign still holds 2850 in escrow
PASS  release goes through once the work is approved — HTTP 201
PASS  the settled escrow closed the milestone it paid for — status=PAID
PASS  an unrelated brand cannot attach a contract to this campaign
      — HTTP 404: Campaign not found
PASS  a contract cannot state a price the creator never agreed to
      — HTTP 400: The agreed price for this creator is 3000
PASS  the price cannot be edited away afterwards — HTTP 400
PASS  debits equal credits across the whole ledger
```

Script: `server/scripts/verify-product-p0.ts`. Escrow rows are seeded directly
because funding calls Cashfree; the funding *guard* still runs over HTTP because
it executes before the provider is touched.

**e2e — 13 passing,** unchanged. **Lint — 0 errors.** **Typecheck — clean.**

---

## Found while doing this, and fixed

- `releaseEscrow` still used `BigInt(Math.round(amount))`, so a 0.5-paise
  release rounded up to 1 — the same defect the red team found in
  `requestPayout` (RT-P3-1) and which was only fixed there. Now `@IsInt` at the
  DTO and `Number.isInteger` in the service.
- **A brand could attach a contract to another brand's campaign.** `campaignId`
  came straight from the request body with nothing checking it. Probed live
  first: an unrelated brand got a **201** and the row stored the victim's
  campaign id. Nothing leaked outward — campaign detail does not return
  contracts — but it pollutes another brand's campaign, and the agreed-price
  rule keys off exactly that field, so leaving it unchecked would have turned
  reconciliation into a way to reach into someone else's deal. Now 404, and the
  same attack was re-run to confirm it.
- The wallet money endpoints took a bare `@Body() body: { … }`. A type
  annotation is erased, so those were the only endpoints in the app with no DTO
  whitelist. **Probed first and it was not exploitable** — the services read
  named fields rather than spreading the body, and malformed input already
  produced 4xx — but the whitelist is what keeps that true of the next change.
  DTOs added.

## Stated honestly: what these checks do *not* do

- **The id validators are weaker than they look.** The pipe runs with
  `enableImplicitConversion`, which stringifies a value before `@IsString` sees
  it, so a malformed id becomes a 404 rather than a 400. That option is
  load-bearing for numeric query params across the app, so it stays. The
  services do not trust the ids anyway — each re-reads the row and checks
  ownership.
- **The contract is joined to the agreed price, not made the source of it.**
  The audit named the contract as the source of truth; the implementation keeps
  the application's `agreedAmount` as the single number and requires the
  contract to agree with it, because that is what the offer flow produces and
  what `fundEscrow` already had in hand. The direction is inverted from the
  audit's wording, but the three values can no longer disagree.
- **Cashfree remains unexecuted.** `BLOCKED — no sandbox credentials.` No
  payment has been run against a real provider, so nothing here proves the
  funding path end to end — only the guard in front of it.

## Still open from the audit

P1-PRODUCT-4 (application lifecycle visible to the creator), and §6 items 4–10:
reviews, creator score, rebooking, the unified financial centre, portfolio,
teams. P0 is done; the product is not.
