# Instilify — Build Plan, September 2026

**Written:** 4 Sep 2026 · **Base HEAD:** `73321ce` · **Tree:** clean, 1187/1187 tests green

This plan exists because the last gap document (`CURRENT_GAPS_14AUG.md`) predates
the social/tracking work and the Phase 9/10 commits, and because the strategy
review of 4 Sep asked for two different things at once: close the gaps that stop
Instilify taking a rupee, and build the features a market analysis asked for.
Those are not the same list and they do not have the same urgency.

---

## The ordering rule

**Anything that touches the money spine goes first.** Not because it is the most
valuable, but because it is the only work whose cost rises after launch. A
withholding added to a ledger with no live escrows is a migration. The same
withholding added later has to reason about deals already funded under the old
maths, and every one of them has to be explained to a creator and to the tax
department. Everything else — dashboards, integrations, matching — can be built
against a live product without rewriting history.

Second rule: **build to the provider boundary, then stop.** This is how Cashfree
was done and it worked — every step of the money loop is tested except the
provider call itself. Shopify and Meta get the same treatment: the adapter, the
model, the tests against a signing mock, and a `verify-*.ts` that refuses to run
without credentials rather than simulating a pass.

---

## Phase 0 — Green tree ✅ done 4 Sep

`npx prisma generate` had not been run since the 21 Aug `social_accounts` and
`attribution_tracking` migrations, so a fresh clone failed typecheck on two
lines of `tracking.service.ts` and 8 tests in the social-sync suite. CI ran the
generate step and was green throughout, which is exactly why nobody noticed.

Now: typecheck clean, 58/58 suites, 1187/1187 tests.

---

## Phase 1 — The tax spine 🔨 in progress

**Why first:** `grep -rni "tds|194|withholding" src` returned nothing. An Indian
marketplace that pays creators is an *e-commerce operator* under Income Tax
s.194-O and must deduct TDS on the gross amount it credits them. The ledger
currently knows one withholding — the platform fee — and the release maths is
built around exactly that one.

**What gets built:**

- `escrow.tdsAmount` / `tdsBps` and `escrow.gstOnFee` / `gstBps`, snapshotted at
  funding beside the existing `feeBps`, for the same reason: a rate change must
  price new deals and leave running ones untouched.
- The invariant widens from `creatorAmount + platformFee = amount` to
  `creatorAmount + platformFee + gstOnFee + tdsAmount = amount`, so `ESCROW_HELD`
  still empties exactly and `money-invariants.ts` still has something total to
  check.
- Two new ledger accounts, `TDS_PAYABLE` and `GST_PAYABLE`. Both are
  liabilities: that money is collected on someone else's behalf and is not
  revenue. Keeping it in `PLATFORM_FEE` would overstate revenue by the exact
  amount that is owed to the government, which is the worst possible place for
  an error.
- `TdsRecord`, one row per deduction, carrying what a 26Q return needs: deductee,
  PAN, section, gross, rate, amount, quarter, financial year, and the challan it
  was later deposited under.
- Rate rules as pure functions in `src/tax/withholding.ts`, unit-tested without a
  database: 0.1% under 194-O, **5% under the proviso to s.206AA when no PAN is
  on file**, and the
  ₹5,00,000 per-year threshold for individuals who have given a PAN.
- GST at 18% on the platform commission, split CGST+SGST or IGST by comparing the
  place of supply against the platform's own state.

**Deliberately not in this phase:** GST TCS under s.52. It applies only to
GST-registered creators, most micro-creators are not registered, and the
withholding list is built as a list precisely so it can be added without
touching the escrow maths again.

---

## Phase 2 — Somewhere to run

No `fly.toml`, `render.yaml`, `vercel.json`, `Procfile`, k8s manifest or
Terraform exists anywhere in the repo. There is a `Dockerfile` and a
`docker-compose.yml` for local work and nothing that says where this runs.

Consequence: no public HTTPS URL, so the Cashfree webhook has never been
delivered, so the money loop has never run against the real provider. This
blocks more than it looks like it does.

Deliverable: a chosen host with staging and production, secrets held somewhere
that is not a file, and `verify-cashfree.ts` executed against the sandbox.

---

## Phase 3 — The brand dashboard on the web

118 mobile screens. 8 static marketing pages on the web, no login among them.

The entire brand side of a two-sided marketplace is a phone app. A brand's
marketing manager will not write a brief, shortlist twenty creators, read a
contract, review deliverables and release ₹2,00,000 from a phone. Creator-side
mobile-first is right; brand-side mobile-only is the largest product gap in the
repo.

The server already exposes everything this needs, so it is a Next application
against an existing API, not new backend work.

---

## Phase 4 — Instruments

- Product analytics. There is no PostHog, Mixpanel or equivalent anywhere. The
  Prometheus metrics measure whether the server is alive, which is a different
  question from whether the product works. Without this, campaign fill rate,
  activation and time-to-first-match cannot be answered — and those are the
  three numbers the strategy review says to run the company on.
- Alerting on top of `metrics.service.ts`. A failed escrow release at 02:00
  currently waits until someone looks.

---

## Phase 5 — The strategy document's features

Ordered by cost-to-value, not by the order they appeared in the document.

1. **Tiered take rate.** The fee is already configurable and snapshotted; making
   it a function of the brand's subscription tier is a small change to one
   function. This is the "free marketplace → paid OS" model in code.
2. **Explainable matching.** `discover.service.ts` already ranks with an LLM and
   falls back to engagement sort. What it cannot do is say *why*, and the
   "why this creator" narrative is the part of the proposed AI feature that
   actually builds trust.
3. **Referral loop.** `ReferralCode`, `Referral`, `Badge` and `UserBadge` models
   exist and are unused by any growth mechanic. Verified Pro + a search boost is
   wiring, not new schema.
4. **pgvector semantic search.** Deferred on purpose. At the current creator
   count, filtering then LLM-ranking is cheaper, faster to debug and can explain
   itself. This becomes correct somewhere north of ~50,000 creators, when
   sending the candidate list to a model stops being viable.

---

## Phase 6 — Integrations, to the provider boundary

- **Shopify**: OAuth app, zero-value gifting orders, unique discount codes per
  creator, order attribution back to `Conversion`. Needs a Partner account to
  test; built and mocked until then.
- **Meta / TikTok whitelisting**: the partnership-ads permission flow. Needs Meta
  app review and business verification, which is a months-long external process —
  so the model and the adapter get built now and the credential wait happens in
  parallel rather than after.

---

## What no amount of coding will finish

Listed here so the plan does not read as if the product ships at the end of it.

- Company entity, GST registration, current account.
- Cashfree business KYC and approval for the marketplace payout use case.
- `npx eas init` — `app.json` has no `extra.eas.projectId`, so the mobile app
  cannot be built for either store at all. Two minutes, needs an Expo login.
- A named Grievance Officer with a real inbox (IT Rules 2021).
- A lawyer over the drafts in `docs/legal/`.
