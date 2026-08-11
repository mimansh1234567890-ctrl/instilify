# Instilify — Product Coherence Implementation Plan

**Date:** 11 August 2026 · **Phase 0 output** · Source of truth:
`docs/PRODUCT_COMPLETENESS_AUDIT.md`

Measured, not estimated:

| | Count |
|---|---:|
| Mobile screens (`app/**/*.tsx`) | 92 |
| …containing `notReady` | 57 |
| …that call the API | 19 |
| Server modules | 24 |
| HTTP routes | 84 |
| Schema models | 52 |
| …touched by any server code | 28 |
| …untouched | 24 |
| Unit tests / e2e | 400 / 13 |

The 24 untouched models are the honest measure of the gap: **Organization,
OrgMember, Session, Passkey, TwoFactor, MagicLink, PortfolioItem,
ContractTemplate, CrmContact, CrmDeal, CrmActivity, Badge, UserBadge,
Subscription, CampaignMetric, SavedReport, ReferralCode, Referral,
CalendarEvent, AiJob, Automation, DataExport, FeatureFlag, SystemConfig.**

`Review` is touched only by the data-export path — it is read for GDPR export
and **never written**, exactly as the audit said.

---

## The dependency graph

Everything below hangs off one spine. Nothing later can be built honestly
before the thing above it exists, which is what makes the order forced rather
than chosen.

```
        Application  ──┐
             │        │  (Phase 7: lifecycle — VIEWED, NEGOTIATING)
        Offer/counter ─┤  ✅ built
             │        │
      agreedAmount ────┴─── the single commercial number
             │
   ┌─────────┼─────────┐
Contract   Escrow   Milestones      (Phase 3: all three must equal it)
   │         │          │            ✅ contract, ✅ escrow floor
   │         │          │            ❌ SUM(milestones) = agreed
   │         │          │
   │         │     Deliverable versions  ✅ built
   │         │          │                ❌ per-version review record
   │         │          │
   │         └──── Release ──── requires APPROVED milestone ✅
   │                  │         ❌ requires milestone FUNDED
   │                  │
   └──────────── Campaign completion ✅ (escrow + dispute gates)
                      │
                   Review          ❌ nothing writes it
                      │
              Creator Score        ❌ trustScore/completionRate are defaults
                      │
              Reputation history   ❌
                      │
                 Save creator      ❌ CrmContact untouched
                      │
                   Rebook          ❌
```

Cross-cutting, therefore last: **notifications** on every transition
(Phase 15), the **deal activity timeline** (Phase 16), and the **financial
centre** (Phase 14) — each of these reads from the objects above and cannot be
correct before they are.

---

## Existing → Modified → New → Removed → Deferred

### Existing — preserve, do not rewrite
Auth/sessions, campaign lifecycle, applications, escrow, **double-entry
ledger**, milestones, disputes, contracts, object authorization, account
deletion, data export, consent, backup/restore. The financial infrastructure is
verified and stays. Every new invariant below is a *guard in front of* it, not
a change to it.

### Already built this session (P0 of the audit)
| Phase | Item | State |
|---|---|---|
| 1 | Offer / counter-offer, history, accept/reject/withdraw | ✅ |
| 3 | Contract total = agreed price (create + edit) | ✅ |
| 3 | Escrow cannot underfund the agreed price | ✅ |
| 4 | Release requires an APPROVED milestone | ✅ |
| 4 | Settled escrow marks milestones PAID | ✅ |
| 5 | Milestones cannot overrun campaign budget | ✅ |
| 6 | `MilestoneDeliverable` immutable versions | ✅ |
| 8 | Campaign cannot complete with held escrow or open dispute | ✅ |

### Modified
- `Offer` — add `expiresAt` and an `EXPIRED` status (Phase 1 lists expire; not
  built). Enforce immutability of superseded offers.
- `MilestoneDeliverable` — add `status`, `reviewComments`, `reviewedById`,
  `reviewedAt` so a dispute can answer *"what was said about each version"*,
  not merely *"what was submitted"* (Phase 6).
- `ApplicationStatus` — add `VIEWED` and `NEGOTIATING` (Phase 7).
- `campaigns.service` — milestone sum must equal the agreed amount, not merely
  stay under the campaign budget (Phase 3).
- `wallet.service` — release must check the milestone is *funded*, not only
  approved (Phase 5).
- `notifications.service` — event on every transition, deduplicated (Phase 15).

### New
| Module | Phase | Purpose |
|---|---|---|
| `reviews` | 9 | Mutual review, gated on a genuinely completed deal |
| `reputation` | 10, 11 | Creator score from settled outcomes; documented formula |
| `saved-creators` | 13 | CRM seed on `CrmContact` — save, tag, private note |
| `rebook` | 12 | Previous terms surfaced, never silently reused |
| `timeline` | 16 | Unified deal activity, read from `AuditLog` |
| `financial-centre` | 14 | Read model over the ledger; **no new money tables** |

### Removed / hidden
Phase 20: `integrations`, tax centre, AI screens, leaderboard, achievements,
creator wrapped, competitor analysis, hashtag research, growth tracker — hidden
behind a single build-time flag rather than deleted, so nothing is lost and no
fake button ships.

### Deferred, with reason
| Phase | Item | Why |
|---|---|---|
| 17 | Portfolio | The prompt gates it on real completed campaigns existing. None do yet. |
| 18 | Media kit | Same gate — it renders portfolio + verified performance. |
| 19 | Agency / Organization | The prompt gates it on the core deal loop working. |
| 21 | AI, analytics, gamification, tax, automation, subscriptions | Explicitly not to be built. |
| 22–26 | UX redesign, design system, mobile/web UX, states | 92 screens. Real work, but a different discipline and an order of magnitude beyond this pass — see the note below. |

---

## Order of execution

**P0 — the deal is one object**
1. Milestone sum = agreed amount (closes the last leg of Phase 3)
2. Release requires a funded milestone (Phase 5)
3. Offer expiry + immutability (completes Phase 1)
4. Per-version deliverable review record (completes Phase 6)

**P1 — the loop closes**
5. Application lifecycle: VIEWED, NEGOTIATING (Phase 7)
6. Mutual reviews, gated on a completed deal (Phase 9)
7. Creator score from settled outcomes, formula documented (Phases 10, 11)

**P2 — retention**
8. Save creator (Phase 13) → rebook (Phase 12)
9. Financial centre as a read model (Phase 14)

**P3 — visibility**
10. Notifications on every transition (Phase 15)
11. Deal activity timeline (Phase 16)
12. Hide unbuilt features (Phase 20)

Then Phase 28 invariant tests, Phase 29 end-to-end journeys with evidence, and
Phase 30's final audit.

---

## Stated up front, so it is not a surprise at the end

**Phases 22–26 will not be completed in this pass.** Redesigning 92 screens
around a deal workspace, establishing a distinct visual identity, and adding
loading/empty/error/offline states to every production workflow is real,
necessary work — and it is a design effort measured in weeks, not a step in a
backend implementation pass. Claiming it done because some screens were
restyled would be exactly the kind of "screens exist, workflow doesn't" that
this audit was written to stop.

What this pass *can* honestly deliver is the thing Phase 27 demands come first:
database → service → authorization → API → test → notification, for the whole
deal loop. The UI then has something real to be designed against.

**Cashfree remains unexecuted** — no sandbox credentials. Every payment path is
verified up to the provider boundary and no further, and is reported that way.
