# Instilify — Existing System Audit

Measured against the repository, not against intent. Every number here came
from a command run on this checkout, and every "works" claim was verified by
running it. Where something was not verified, it says so.

**Last refreshed:** 9 Aug 2026
**Verified state:** mobile `tsc` 0 + 45 tests · server `tsc` 0 + 92 tests · web `tsc` 0 + build clean
**45 endpoints · 3 migrations · backend runs against real Postgres and Redis**

This document is kept current rather than rewritten. Items fixed since the
first pass are struck through with what replaced them, so the history of what
was wrong stays visible.

---

## 1. Existing architecture

Three projects in one repository, each installing and building separately.

| | Stack | Size |
|---|---|---|
| Mobile (repo root) | Expo SDK 57 · Expo Router · RN 0.86 | 91 screens, 18,007 lines |
| `server/` | NestJS · Prisma · PostgreSQL · Redis | 41 files, 2,367 lines, 38 endpoints |
| `web/` | Next.js · Tailwind · Framer Motion | 5 files, 696 lines — marketing only |

Supporting: 12 shared RN components, 13 `lib/` modules, Docker Compose for
Postgres/Redis/pgAdmin, GitHub Actions CI with three jobs.

The mobile app's `tsconfig.json` excludes `server/` and `web/`; they have their
own configs. Type-checking them together produced ~300 phantom errors because
NestJS needs decorator support the Expo config does not enable.

---

## 2. What actually works — verified by running it

The backend has been started against real Postgres and Redis, seeded, and
driven with real HTTP requests. These are not inferences:

| Behaviour | Evidence |
|---|---|
| Login issues a JWT | `POST /api/auth/login` → `accessToken` |
| Authenticated reads | `/users/me`, `/campaigns` return real seeded rows |
| Role separation | creator → `POST /campaigns` = **403**; brand → `apply` = **403** |
| Apply guards | missing campaign = **404**, DRAFT campaign = **400**, duplicate = **400** |
| Money guards | negative payout = **400**; creator releasing escrow = **403** |
| Mobile app boots | Expo web build renders; auth guard redirects to `/onboarding` |

Also working: bcrypt password hashing (cost 12), JWT refresh-on-401 (deduped,
once per burst), OTP reset flow end to end, WebSocket chat gateway with token
verification on connect, session persistence across restart, per-account
storage scoping, 0 dead controls across 91 screens.

---

## 3. What partially works

**Mobile data.** 13 modules read the API — auth, campaigns, chat, discover,
wallet, notifications, analytics, invoices, withdraw, profile-setup,
campaign-apply, campaign-detail, forgot-password. The other ~78 screens render
hardcoded arrays. Contracts, payouts, proposals, CRM, calendar and reports all
look functional and are not.

**AI.** `discover.service` calls OpenAI for creator matching — real code, but
`OPENAI_API_KEY` is empty, so it cannot run. Every other "AI" screen
(assistant, caption generator, insights, campaign generator) is UI only.

**Placeholders.** 137 `notReady()` calls. Each answers the tap and explains
itself, which beats a dead button, but the feature behind it does not exist.

---

## 4. What is broken or missing

**~~No migrations~~ — fixed.** `prisma/migrations/0_init` now exists (45
tables, 16 enums, 106 indexes) and both databases are baselined. Schema changes
go through `migrate deploy` from here.

Fixing it surfaced a worse problem: a **host Postgres was shadowing the
container**. Both listened on 5432, the host binding won `localhost`, so the
app had been talking to a stray host database while `docker compose ps` showed
a healthy container nobody was using. The container is now on 5433.

~~**File storage is local disk.** `uploads.service` does `fs.writeFileSync` into
a local directory. No S3, no signed URLs, no expiry, no MIME validation, no
size limit enforcement, no malware scanning. Files are served directly. This
does not survive a container restart and cannot scale past one instance.~~
**Fixed.** Uploads now go through a `StorageProvider` interface — S3 (or any
S3-compatible bucket) when configured, local disk otherwise, with the app
unaware of which. The type is read from the file's own magic bytes against an
allowlist, so an executable renamed `.jpg` is refused; keys are generated, not
built from the client's filename; and reads go through signed URLs that expire.
Ownership is checked on every re-sign and delete. A production boot without S3
logs an error rather than failing quietly.

**No webhooks, no idempotency.** Zero webhook endpoints and zero idempotency
handling. Payment state can therefore only be set by the client path — the
exact thing section 12 of the brief forbids. A duplicate or delayed provider
callback has nowhere to land.

**No double-entry ledger.** `Transaction` rows are written next to a
`Wallet.balance` field that is incremented and decremented directly. Balances
are derived from a mutable column, not from immutable entries. There is no
reconciliation path.

**Multi-tenancy is dormant, not broken.** `Organization` and `OrgMember` both
exist, and `orgId` appears 25 times in the schema — but **zero times anywhere
in `server/src`**. Nothing sets it, nothing reads it, and there are no
organization endpoints. Everything is scoped by `userId` (85 places) and
`brandId` (15), and those checks are enforced.

Two corrections to earlier drafts of this audit, both mine:

- The first draft called this a tenant-isolation hole. That overstated it:
  there are no tenants yet. It is a feature to build for agencies, not a leak
  to plug.
- The correction itself then claimed there was no membership model. There is —
  it is called `OrgMember`, and I had grepped for `OrganizationMember`. The
  conclusion is unchanged, because the model is as unused as the column.

What the 25 dead columns actually are is a trap. They read as though tenancy is
handled, so the first person to add an org feature will write queries that look
consistent with the schema and leak across tenants — every one of those queries
needs an `orgId` filter that no existing query models. Either tenancy gets
built deliberately, with scoping enforced in one place, or the columns should
go. Leaving them is the option that eventually causes the breach.

**No admin panel.** No admin module server-side, no admin screens in the app.

**Eight models with no API:** Contract, Dispute, Subscription, Review,
CalendarEvent, Referral, AuditLog, FeatureFlag. The screens for several of
these exist and show fabricated data.

**No observability.** Zero references to health checks, structured logging,
Sentry, or request IDs.

---

## 5. Security

Fixed during this audit, with tests pinning each:

- `escrow/release` had **no authorisation at all** — the controller never took
  `@Req()`, so any authenticated user could release any escrow to any account
  for any amount.
- `requestPayout` never checked the balance before `decrement`, and no endpoint
  checked the amount was positive. A negative payout would have **credited**
  the wallet.
- OTP came from `Math.random()` (predictable), had **no attempt limit** on a
  six-digit code, and `forgotPassword` answered "No account found with this
  email" — an oracle for testing which addresses are registered.
- `login` leaked the same way, and returned measurably faster for an unknown
  email because bcrypt never ran.
- No rate limiting anywhere; no security headers; Swagger served in production
  with every path missing the `/api` prefix.

Still open: no MFA, no device/session management, no passkeys, no email
verification, no account deletion, no audit log, no consent management.

---

## 6. Risks

**Financial.** No ledger, no webhooks, no idempotency, no reconciliation. Money
movement is currently a mutable balance column. This is the highest risk in the
system and the least ready.

**Data.** No migrations means no safe schema change. No backups configured. No
soft delete on most models.

**Operational.** ~~Local-disk uploads make the server stateful — it cannot run
more than one instance. No health checks means no orchestrator can tell whether
it is alive.~~ Both fixed: storage is behind an interface with an S3 adapter,
and `/health/live` and `/health/ready` are separate.

**Compliance.** GST fields exist on Invoice, but tax rules are hardcoded at
18%. No data export, no account deletion, no consent records.

**Deployment.** Nothing has been deployed. No staging. No secrets manager —
`server/.env` holds real values and was one `git add -A` away from entering
history before `.gitignore` was fixed.

---

## 7. Blocked on credentials, not on code

| Missing | Blocks |
|---|---|
| `STRIPE_SECRET_KEY` | **Escrow, payouts — the core business loop.** Verified: payout stops at "Stripe account not connected" |
| `eas.projectId` | Any device build. `npx eas init` |
| `GOOGLE_CLIENT_ID/SECRET` | Google sign-in (both sides coded and waiting) |
| `OPENAI_API_KEY` | AI matching (code exists) |

---

## 8. Preserve · refactor · rebuild

**Preserve.** The Prisma schema is thorough and well-indexed. The NestJS module
structure is clean. Ownership checks on campaigns are correct. The mobile
provider architecture (chat, campaigns, notifications) is sound. `lib/api.ts`
is a capable client. The design token system is real and adopted.

**Refactor.** Wallet balance → ledger-derived. Uploads → object storage behind
an interface. Payments → provider abstraction with webhooks. Tenancy → scope
every org-owned query.

**Rebuild.** Nothing. There is no subsystem here worth throwing away.

---

## 8a. Progress since the first audit

**P1 — money, done.**

- Migrations baselined (`0_init`, 45 tables / 16 enums / 106 indexes) plus two
  more. `db:push` is no longer used.
- Double-entry ledger: balances derived from immutable entries, `BigInt` minor
  units, postings that must balance, idempotency keys. Proven against the real
  database, not only mocks.
- `PaymentProvider` interface with a Stripe adapter behind an injection token,
  and `fundEscrow`/`requestPayout` routed through it rather than past it.
- Verified webhooks: `rawBody` enabled (signature checking existed but could
  never have worked without it), unique `(provider, eventId)`, ledger postings
  keyed by event id, failures rethrown so the provider retries.
- **Double-spend closed.** Payout read the balance, checked it, then posted —
  two concurrent requests both passed. Now one locked transaction
  (`SELECT … FOR UPDATE`). Demonstrated live: one posted, one refused, balance
  exactly zero.
- **100x unit error found and fixed.** The ledger stored paise while the app
  sent rupees; a ₹5,000 withdrawal would have been recorded as ₹50.

**P2 — production infrastructure, started.**

- `/health/live` and `/health/ready`, separated so a database blip does not
  restart containers. Exempt from the throttler.
- Request ids on every request, echoed in `x-request-id`, with per-request
  logging.
- **Two shadow services found.** A host Postgres owned 5432 and a host Redis
  owned 6379, so `docker compose up` started containers nothing talked to. The
  Redis one surfaced only because a health check called a stopped container
  healthy. Containers are on 5433 and 6380 now.

- **Object storage.** Uploads moved behind `StorageProvider` (local + S3),
  with magic-byte type sniffing, a 50MB cap, generated keys, expiring signed
  URLs and per-owner access checks. The existing `File` model already had the
  right columns, so no schema change was needed. 26 tests.

- **Error monitoring.** There was no exception filter at all, so an unexpected
  throw became a bare 500 that nothing recorded, and a Prisma error returned
  its own message — which names tables and columns. Now a global filter keeps
  the status and message of expected failures, returns a generic message plus
  a request id for everything else, and sends the real error to an
  `ErrorReporter` (console in development, Sentry when `SENTRY_DSN` is set).
  Credentials are redacted before anything leaves the process.
- **Metrics.** A Prometheus endpoint at `GET /api/metrics`, covering request
  count and duration, ledger postings by outcome, and webhooks by outcome —
  the last two because a refused payout is a well-handled 400 and therefore
  invisible in HTTP status codes. Routes are labelled by path *template*, so
  ids never become one series each. The endpoint requires `METRICS_TOKEN` and
  refuses to answer in production without it.

**P2 is complete.**

### Money is no longer stored in a Float

41 monetary columns were `Float` — `Wallet.balance`, `Escrow.amount`,
`Invoice.total`, `Campaign.budgetTotal` and the rest. They are now `BigInt` in
minor units. Percentages, ratings and scores stayed `Float` on purpose:
`taxRate`, `commissionRate`, `completionRate`, `avgEngagement`, `avgRating`,
`aiMatchScore`, `roi` are genuinely fractional and are not money.

**The migration was wrong the first time, and the mistake is worth recording.**
The first version multiplied every value by 100, assuming the columns held
rupees. They did not — they already held paise. The proof was sitting in the
seed data: a transaction of `237500` has a notification beside it reading
"₹2,375 has been credited", and the app writes `parseFloat(rate) * 100` on the
way in and renders `/ 100` on the way out. The bad migration was applied to the
development database, caught by checking the values afterwards rather than
assuming, reverted in place without data loss, rewritten as a pure type change,
and then verified twice: the dev data restored to its exact pre-migration
checksums, and the full chain re-applied to a scratch database from empty.

**Two hazards the compiler cannot see.** Worth knowing before touching money:

- Prisma's input types accept `bigint | number` for a `BigInt` column, so
  writing a plain rupee `number` compiles and silently stores a hundredth of
  the intended amount. `tsc` only guards the read path. Write sites were
  audited by hand.
- `JSON.stringify` throws on a `BigInt`, so every endpoint returning money
  would have become a 500. A global interceptor converts `BigInt` to `Number`
  at the response boundary — safe here because 2^53 paise is about ₹90
  trillion, and the reason ids are strings rather than numbers in this schema.

Amounts stay in **minor units on the wire**. `toMinor`/`fromMinor` in
`server/src/common/money.ts` and `lib/money.ts` are the only places the
boundary is crossed. `toMinor` refuses anything finer than a paisa rather than
guessing: `1.005` is really `1.00499999999999989` as a double, so rounding it
gives 100 paise where the caller meant 101, and neither answer is recoverable.

Alongside this, the app's money rendering was consolidated. Eleven screens
formatted amounts by hand — `/1000` with a `K` suffix, `/100000` with an `L` —
and six still printed `$` on an INR product. All of them now go through
`money`/`moneyShort`, and the two screens that touch server amounts go through
`fromMinor`/`toMinor`.

One deliberate non-change: the upload path ignores the client's declared
`Content-Type` entirely rather than rejecting when it disagrees with the bytes.
Rejecting sounds stricter but only breaks honest clients — the mobile app
labels every pick `image/jpeg` — and adds nothing, since the sniffed type is
what gets stored and served either way.

**Payments note:** the initial India provider is **Cashfree**, not Razorpay.
The interface is provider-agnostic, so this is an adapter plus one line in
`payments.module.ts` — no consumer changes.

---

## 9. Roadmap, in dependency order

Each phase ends green on `tsc`, tests and build, and is committed separately.

**P0 — unblock (needs the user)**
`eas init`; Stripe test keys; Google OAuth credentials.

**P1 — make money safe. ~~Pending~~ done**, except the Cashfree adapter and
removing the `Transaction`/ledger double bookkeeping.

**P2 — make it operable. ~~Pending~~ done.** Health, readiness, request ids;
object storage behind an interface with signed URLs and MIME/size validation;
error monitoring; metrics.

**P3 — decide on tenancy.** There is no hole to close today. The work is to
either build agency tenancy properly — org scoping enforced in one place, org
id never accepted from the client — or drop the 25 unused `orgId` columns so
the schema stops implying a guarantee no code provides.

**P4 — finish the domain.** Contracts, Disputes, Reviews, Subscriptions APIs
(models already exist). Full campaign state machine with server-side transition
validation and an audit trail.

**P5 — connect the app.** Replace hardcoded arrays screen by screen. Every
screen gets loading, empty, error and offline states.

**P6 — admin.** Users, campaigns, payments, disputes, moderation, feature
flags, audit log.

**P7 — AI as a layer.** Permission-aware retrieval; verified/estimated/reported
data clearly separated; no fabricated metrics.

**P8 — compliance and store readiness.** Data export, account deletion,
consent, privacy policy, store billing rules.

---

## 10. Scope note

This is 22 phases of work — a team-quarters programme, not a session. The
sequencing above is what protects you: money correctness before features,
because a bug in P1 costs real money and a gap in P5 costs a screen.

The single most valuable next step is **P1**, and its first task —
a migrations baseline — needs no credentials and can start immediately.
