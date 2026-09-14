# Authorization and field-level privacy matrix

**Date:** 14 September 2026 · **HEAD:** `2b982b2` · **Baseline:** `docs/BACKEND_READINESS_AUDIT.md`, `docs/PRODUCTION_READINESS_MATRIX.md`

**Verdict: no current vulnerability was found.** Every scan below came back clean or came back with something already deliberately handled. Three findings, all P2/P3, none exploitable. One guard test added; no production code changed.

That is an unusual result and it is stated plainly rather than padded — this codebase has been through several security passes and the evidence shows it.

---

## 1. Secret-bearing columns — the leak hunt

Six columns in the schema carry a secret:

`passwordHash` · `accessTokenEnc` · `refreshTokenEnc` · `panEnc` · `conversionApiKey` · `secretEnc`

Every Prisma query against a model owning one of these was extracted mechanically and checked for a missing `select`/`omit`. **Ten sites.** Each one resolved:

| Site | Verdict |
|---|---|
| `auth.service.ts` ×6 | **Correct** — password verification needs the hash; none of these objects is returned |
| `users.service.ts:9` (`findById`) | **Correct** — destructures `passwordHash` out before returning |
| `users.service.ts` (`findPublicProfile`) | **Correct, and notably so** — selects field by field, with a comment explaining why spread-minus-password is right for your own record and wrong for a stranger's: *"it would hand out email, push token and provider ids to any signed-in account"* |
| `account.service.ts:68` (`exportData`) | **Correct** — the user's own data by right; strips the hash |
| `tracking.service.ts:139` | **Correct** — a short-code collision check; the result is never returned. The API key is returned exactly once at creation and *"never retrievable again"* |
| `ai-insights.service.ts:96` | **Correct, narrowly** — see §1.1 |

### 1.1 The one worth looking at twice

`gatherCreatorData` loads the full `User` row, hash included, and the result feeds an **LLM prompt**. If that object were interpolated, a password hash would be sent to a third-party model.

It is not. The function returns an explicit projection — `name`, `niche`, follower counts, rate, deal counts, platforms — and the prompt interpolates named fields only. **Not a leak.**

Still the one place where a careless edit (`JSON.stringify(profile)`, a spread) would become a real one. Recorded as **P3, defence in depth**, not as a defect.

---

## 2. Mass assignment

Every DTO / request-body class was scanned for fields naming ownership or state: `userId`, `ownerId`, `organizationId`, `principalId`, `agentId`, `creatorId`, `brandId`, `accountId`, `role`, `permissions`, `status`, `verified`, `trustScore`, `verifiedPro`, `verifiedFollowers`, `balance`.

**22 occurrences. None over-permitted.**

| Field | Sites | Verdict |
|---|---|---|
| `role` | `RegisterDto`, `GoogleAuthDto` | **Both safe, by two different mechanisms** — see §2.1 |
| `status` | invoice / contract / dispute / safety transition DTOs | Legitimate: the caller is *requesting* a transition. Validated by `assertTransition` and actor checks |
| `creatorId` | contract, shipment, permission, milestone-assign DTOs | Legitimate: naming the counterparty on a deal the caller is party to; the deal membership is the check |
| `verified` | `VerifyDto` (`operations.controller.ts`) | Staff-only route |

### 2.1 Role at sign-up — both paths closed, differently

This is the classic privilege escalation, and the repository has already been bitten by it once (a `POST /auth/register` with `role: ADMIN` returned a token whose claim said ADMIN).

- **`register`** — `isRegisterableRole(dto.role)` → throws `'That role cannot be chosen at sign-up'`. A **denylist**, at `auth.service.ts:185`.
- **`googleAuth`** — `const newRole = role === UserRole.BRAND ? UserRole.BRAND : UserRole.CREATOR`. An **allowlist** of two, defaulting to CREATOR. Sending `role: 'ADMIN'` produces a CREATOR.

Both are safe. They use opposite mechanisms, which is a **P3 consistency note** — an allowlist is the stronger of the two, and a future role added to `isRegisterableRole` would not automatically become available on the Google path (nor should it, silently).

---

## 3. Route-level authorization

From the baseline audit, re-confirmed: **310 of 336 routes carry a guard.** The 26 without one are auth endpoints, health probes, the Cashfree webhook, the tracking redirect and postback, and four signed-link readers. Each was verified individually — signed links use HMAC plus expiry, `/files/:key` adds a path-traversal guard, `/metrics` uses a constant-time token compare, and `/reconciliation` is deliberately public and returns no amounts, no ids and no person-level data.

---

## 4. Object-level authorization and IDOR

Proven by existing e2e rather than asserted:

| Resource | Coverage |
|---|---|
| Escrow / money | `idor-money.e2e-spec.ts` — a stranger is refused every money route on a foreign deal, cannot release *"to anyone, including itself"*, cannot read a foreign escrow, and does not see it in their own list |
| Rival brands | same spec — *"reaches a rival brand without its applicants or escrows"* |
| Documents / agreements | `agreement-access.e2e-spec.ts`, `signed-links.e2e-spec.ts` |
| Uploads | `upload-serving.e2e-spec.ts` |
| Organizations | `organizations.e2e-spec.ts` |
| Agency financials | `agency/__tests__/financial-visibility.spec.ts` — asserts the boundary **in both directions** |
| Auth surface | `hostile-auth.e2e-spec.ts` |

**A convention worth naming:** a non-party is told the object **does not exist**, not that they may not touch it (`chat.service.ts:158-163`, and the same in contracts, disputes and uploads). A 403 confirms an id is real; a 404 does not.

---

## 5. Messaging privacy, including WebSockets

HTTP authorization does not protect socket behaviour, so each was checked separately.

| Surface | Check | Evidence |
|---|---|---|
| `getMessages` | `assertMember` | `chat.service.ts:167` |
| `sendMessage` (HTTP) | `assertMember` | `:180` |
| Gateway connect | JWT verified; joins only the user's own rooms | `chat.gateway.ts:57,70-75` |
| `sendMessage` (socket) | service throws before the room is joined | `:125-135` |
| `typing` / `stopTyping` | `isMember` | `:177`, `:194` |
| `markRead` | `isMember` | **fixed in `d5bbe0b`** — previously emitted a read receipt into a conversation the caller was not in |
| `markRead` state | `updateMany` scoped to `{ conversationId, userId }` — a non-member changes nothing | `chat.service.ts:223` |

---

## 6. Financial privacy

| Question | Answer |
|---|---|
| Can a user discover another's balance? | No — `/wallet` is self-scoped |
| Another's escrow amount? | No — `idor-money` proves it |
| Another's payout/bank details? | No — details go to Cashfree; only the beneficiary id is stored locally |
| Another's tax position? | No — `/tax` is self-scoped; PAN is encrypted under its own key and only `panLast4` is ever returned |
| Org financials by a low-ranked member? | **No, since the `canSeeFinancials` fix** — this was a real defect, found and closed |

---

## 7. Staff and admin boundary

Ten `/admin/*` routes, all guarded, `@Roles`-gated to ADMIN/SUPER_ADMIN. Staff access is granted by an audited CLI script requiring a written reason — deliberately not an endpoint. `/ops/integrity` is covered by tests asserting it is *"not available to an ordinary user"* and *"not available without a token"*.

---

## 8. Findings

| # | Finding | Class | Priority | Action |
|---|---|---|---|---|
| **P1-1** | `RepresentationScope`'s four values are read by no code | **FUTURE RISK** | P2 | guard test added — see `AGENCY_TEAM_SECURITY.md` |
| **P1-2** | `manager` / `member` have no powers distinct from `viewer` | **PRODUCT DECISION** | P3 | documented; inventing semantics is out of scope |
| **P1-3** | `gatherCreatorData` loads a full `User` (hash included) into a function whose output reaches an LLM | **DEFENCE IN DEPTH** | P3 | safe today via explicit projection; `select` would remove the class |
| **P1-4** | Sign-up role is denylisted on one path and allowlisted on the other | **DOCUMENTATION** | P3 | both safe; noted so a future role is added to both deliberately |

**No P0. No P1 current vulnerability. No production code changed this pass.**

---

## 9. What was added

One test, and only because it converts a document into a failure somebody must answer:

`src/agency/__tests__/representation-scopes.spec.ts` — asserts the scopes are still exactly four, that **no source file outside the test tree reads any of them**, and that the agency controller still exposes no mutating route. If acting-as is ever wired up, this fails and points at the five product questions that have to be settled first.

No other tests were added. §16 says to add them only for verified issues; none were found, and a test count is not a security property.

---

## 9a. Serialization regression guard

Added after this matrix, because §10.3 below asked for it and the reasoning held.

### Protected-field registry

Derived by reading **every field in `schema.prisma`**, not by assuming the five the previous pass happened to hit. `test/protected-fields.ts`.

**Nine credentials, by exact name:**

| Field | Model | What it is |
|---|---|---|
| `passwordHash` | User | bcrypt hash |
| `secretEnc` | TwoFactor | the TOTP seed |
| `backupCodeHashes` | TwoFactor | recovery codes |
| `accessTokenEnc` | CreatorSocialAccount | OAuth access token |
| `refreshTokenEnc` | CreatorSocialAccount | OAuth refresh token |
| `tokenHash` | MagicLink, RefreshToken | sign-in and session tokens |
| `conversionApiKey` | TrackingLink | authenticates a money-bearing postback |
| `panEnc` | TaxProfile | a national identifier |
| `authorizationCodeEnc` | AdPermission | a partnership credential |

**Plus one convention:** any key ending in **`Enc`**. That is this codebase's own marker for ciphertext at rest, and it covers the seven `ShippingAddress`/`Shipment` fields today *and* whatever `…Enc` column somebody adds next without touching this file. A registry alone rots; the convention is what stops it.

### What is deliberately **not** protected

Named explicitly so nobody "helpfully" adds one and starts failing honest responses: `hashtags`, `tokensUsed`, `tokenExpiresAt`, `credentialId` (a WebAuthn id is public by design), `signature` on `EarningsProof` (**a stranger being able to verify it is the feature**), `termsHash`, `brandSignature`, `creatorSignature`, `ipHash`.

Matching is on the **whole key**, never a substring — `secretaryName` is not `secretEnc`. A test asserts exactly that, because a guard that cries wolf gets switched off within a week.

### Boundaries covered

Real HTTP bodies from a booted application — not types, not Prisma queries, since neither is what reaches a client.

| Boundary | Surfaces |
|---|---|
| Authenticated user | `/users/me`, `/profile` |
| Public / stranger | `/users/:id` viewed by another account |
| Discovery | `/discover/creators`, `/search` |
| Financial | `/wallet`, `/wallet/balance`, `/wallet/escrows`, `/wallet/payouts`, `/invoices`, `/tax`, `/earnings` |
| Social (where OAuth tokens live) | `/social/accounts` |
| Messaging | `/chat/conversations` |
| Organisation / agency | `/organizations/current`, `/agency/dashboard`, `/roster`, `/clients`, `/billing` |
| Error payloads | bad login, unknown escrow, unauthenticated, malformed payout |

### The guard cannot pass vacuously

A 4xx cannot leak, so refusals are skipped — but skipping *silently* is how a guard becomes decorative: rename a route, every surface 404s, every assertion passes, nothing is checked. So `inspect()` returns how many bodies it actually read and each block asserts a floor.

**This caught a real defect in the guard itself before it shipped.** The org/agency block originally asked a freshly-registered brand for `/agency/roster` — a brand with no organisation gets a 4xx from all of it, so the block passed having inspected **zero** responses. It now creates an organisation first and inspects five surfaces, including the money routes the owner outranks the `admin` gate to reach.

### What it does not prove

- **Not every endpoint.** Representative boundaries chosen by risk, not coverage percentage.
- **Nothing about authorization** — whether a given caller should see a given *business* field is a different question, answered in §4–§7 above.
- **Nothing about what the backend loads.** `auth.service.ts` must read `passwordHash` to verify a password. The boundary is the response, not the query.
- **Not a data-minimisation rule.** `amount`, `status`, a transaction id and your own `email` are legitimate.

### Static analysis — considered and declined

A lint rule detecting "controller returns a Prisma object" was considered per §13 and **not added**. It would need to follow values across service boundaries to be correct, and a rule that is merely approximate on a security property is worse than none: it trains people to suppress it. The runtime guard asserts the actual property against the actual payload.

---

## 10. Remaining future risks

1. **Delegation without enforcement.** Storage exists, mechanism does not. Guarded.
2. **Three org roles that mean the same thing.** Under-differentiated, not over-permitted.
3. **Field-level privacy is verified by reading, not by a guard.** The strongest available follow-up would be a serialization test in the shape of the existing `moneyUnits` guard — asserting no response ever carries `passwordHash`, `panEnc`, `accessTokenEnc`, `refreshTokenEnc`, `secretEnc` or `conversionApiKey`. Worth doing; it would have found nothing today, which is the point of a guard rather than an argument against one.
