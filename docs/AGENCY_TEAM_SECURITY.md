# Agency and team security

**Date:** 14 September 2026 · **HEAD:** `2b982b2` · **Scope:** the P1 audit gap left open by `docs/BACKEND_READINESS_AUDIT.md` §5–7 — trace agency representation and team permissions route by route.

**Verdict up front: not currently exploitable, and the reason is that acting-as does not exist.** The `Representation` machinery is storage without a mechanism. That is a materially different statement from "it is enforced", and this document keeps the two apart.

---

## 1. Representation — what is actually wired

The schema is complete: `principalId`, `agentId`, `scope[]`, `status`, `validFrom`, `validUntil`, `approvedByPrincipalAt`, unique on `(principalId, agentId)`.

**The code reads it in exactly two places, and writes it in none.**

| Site | What it does |
|---|---|
| `agency.service.ts:88` | `representation.count(...)` — one dashboard number |
| `agency.service.ts:203` | `representation.findMany(...)` — the roster list |

Everywhere else in `src/`, the word "Representation" appears only in **comments** (`templates.controller.ts:24`, `organizations.controller.ts:39`).

### 1.1 The scopes are never consulted

```
grep -rn "NEGOTIATE|ACCEPT_OFFERS|SUBMIT_WORK|VIEW_EARNINGS" src --include=*.ts   → no matches
```

`RepresentationScope` has four values. **Not one of them is read by any code.** The array is storable and has never been the basis of a decision.

### 1.2 There is no route that creates, approves or revokes one

`agency.controller.ts` exposes four routes, all `@Get`:

`GET /agency/dashboard` · `GET /agency/clients` · `GET /agency/roster` · `GET /agency/billing`

No POST, PUT, PATCH or DELETE. So `approvedByPrincipalAt` is written by nothing, and a representation row can only come into existence through direct database access.

---

## 2. The security question, answered literally

§04's checklist, against the code:

| Can an agent currently… | Answer | Why |
|---|---|---|
| act as a creator? | **No** | no acting-as route exists |
| act as a brand? | **No** | same |
| negotiate for another user? | **No** | `/offers`, `/proposals` derive the actor from the JWT; no delegation path reads `Representation` |
| accept an offer for another user? | **No** | same |
| submit work for another user? | **No** | same |
| view another user's earnings? | **No** | `/wallet`, `/earnings` are self-scoped; `VIEW_EARNINGS` is read by nothing |
| access another user's private data? | **No** | `getRoster` returns only the principal's **public** profile fields — id, name, handle, avatarUrl, niche, category. No email, no earnings, no contact details. |

> **Not currently exploitable because acting-as functionality is not exposed.**

This is a **FUTURE RISK**, not a current vulnerability, and it must not be reported as one.

---

## 3. What the two read paths do check

Worth recording, because they are not lax:

**Dashboard count** (`:88`) filters on both:
```
status: 'ACTIVE',
approvedByPrincipalAt: { not: null }
```
Delegation is the principal's to grant, never the agent's to assume — and the query says so.

**Roster** (`:203`) deliberately returns PENDING rows too, but returns `status`, `scope`, `validFrom`, `validUntil` and `approvedByPrincipalAt` as fields so a caller can tell a granted representation from a requested one. It is capped at 500. It exposes no private field of the principal.

---

## 4. A real defect that was already found and fixed

`agency/__tests__/financial-visibility.spec.ts` documents it, and it is the most instructive thing in this area:

> The four `/agency` routes were guarded by `JwtAuthGuard` and scoped by `req.user.orgId`, which made **belonging to an organisation the entire check**. A brand invites a freelancer as a `viewer` to help write briefs; that person could open `/agency/billing` and read every invoice anybody in the organisation had raised or received — who it went to, for how much, what was still outstanding.

`OrgMember.role` had five names and a working rank ordering, and **nothing about money asked who was looking**. Now `canSeeFinancials` gates it. The spec asserts the boundary in both directions, because "a test that only proved a viewer is refused would pass just as well against a service that refused everybody."

Status: **fixed, tested, closed.** Recorded here so it is not rediscovered as new.

---

## 5. Team permissions — the matrix, from code only

`teams/org-roles.ts` is a **rank ordering**, not a permission matrix, and deliberately so: *"Every rule that matters here is comparative… A matrix would state each of those twenty-five times and be wrong in one cell; an ordering states it once."*

```
viewer(0) < member(1) < manager(2) < admin(3) < owner(4)
```

Two gates exist, both at `admin`:

| Action | viewer | member | manager | admin | owner | Enforced at |
|---|:---:|:---:|:---:|:---:|:---:|---|
| Belong to the org, read org basics | ✅ | ✅ | ✅ | ✅ | ✅ | `JwtAuthGuard` + org scope |
| **See org financials** (`/agency/dashboard`, `/clients`, `/billing`) | ❌ | ❌ | ❌ | ✅ | ✅ | `canSeeFinancials` → `agency.service.ts:5` |
| **Manage members** | ❌ | ❌ | ❌ | ✅ | ✅ | `canManageMembers` → `organizations.controller.ts:11` |
| Grant a role above your own | ❌ | ❌ | ❌ | ❌ | ❌ | `assertMayGrant` → `teams.service.ts:4` |
| Act on a member who outranks you | ❌ | ❌ | ❌ | ❌ | ❌ | `assertOutranks` → `teams.service.ts:4` |

**Say it plainly, as §05 requires:** the backend does **not** distinguish `manager` from `member` from `viewer`. Both gates sit at `admin`, so those three roles are currently equivalent in power. They are names in a column, not capabilities.

That is a **PRODUCT DECISION**, not a vulnerability — nothing is over-permitted; three roles are simply under-differentiated. Inventing the missing distinctions is out of scope and would be guessing at semantics nobody has specified.

**One thing done right and worth keeping:** `rankOf` returns `0` for an unrecognised string — *"A role written by an older version, or by hand, must not be treated as powerful because it was not recognised."* It fails closed.

---

## 6. Findings

| # | Finding | Class | Priority |
|---|---|---|---|
| A1 | `RepresentationScope`'s four values are read by no code | **FUTURE RISK** — storage without a mechanism | **P2** |
| A2 | No route creates, approves or revokes a representation; `approvedByPrincipalAt` has no writer | **DOCUMENTATION GAP** — the model implies a flow that does not exist | **P3** |
| A3 | `manager` and `member` have no powers distinct from `viewer` | **PRODUCT DECISION** | **P3** |

**No P0. No P1. No current vulnerability in this area.**

---

## 7. The guard added instead of a fix

There is nothing to fix — but "safe because the feature does not exist" is safe only until somebody builds the feature, and the person who builds it will not read this document first.

So `src/agency/__tests__/representation-scopes.spec.ts` pins the current posture:

- `RepresentationScope` is still exactly the four known values;
- **no source file outside the test tree reads any of them**;
- the agency controller still exposes no mutating route.

If someone adds acting-as, the test fails and points them at §8. That converts a document nobody re-reads into a failure somebody must answer — the same idiom as this repository's existing `screenReach` and `serverReach` guards.

---

## 8. Decisions needing product input, before acting-as is built

Listed so the person building it inherits the questions rather than re-deriving them.

1. **Which scope gates which route**, precisely. `NEGOTIATE` covering `/offers/*` and `SUBMIT_WORK` covering deliverables is a guess until someone decides it.
2. **Does an agent's action appear as the agent or the principal?** The schema comment says "an agency acts through a named person, so there is always a human in the audit trail" — so audit rows should carry both, and `AuditLog` currently has one actor column.
3. **Does `VIEW_EARNINGS` expose gross, net, or the tax breakdown?** A creator's TDS position is more sensitive than their balance.
4. **What happens to in-flight work when a representation is revoked** mid-negotiation?
5. **Should `manager` and `member` mean anything** (§5), or should the roles be collapsed to what is actually enforced?

Until (1)–(4) are answered, building acting-as would be inventing semantics. The current posture — storage present, mechanism absent, guard test in place — is the correct place to stop.
