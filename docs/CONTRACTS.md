# Contracts

## What this is, and what it is not

Instilify records that two parties **accepted a set of terms**. It does not
provide an electronic signature service, and nothing here should be described
to a user as one.

**This has not been reviewed by a lawyer.** Whether an acceptance record is
sufficient in a given jurisdiction, for a given dispute, is not a question this
document can answer. See `docs/legal/README.md`.

---

## Lifecycle

```
DRAFT ──► PENDING_SIGNATURE ──► SIGNED ──► ACTIVE ──► COMPLETED
  │              │                 │          │
  └──► TERMINATED ◄────────────────┴──────────┘
                                   └──► DISPUTED ──► ACTIVE / COMPLETED / TERMINATED
```

`PENDING_SIGNATURE` is the "sent" state and `SIGNED` is the "both accepted"
state. They are named for what the row means rather than for the button that
caused it.

**Editing is only possible in DRAFT.** Once sent, the commercial terms are
frozen. A change after that is a new contract, not an edit — the schema carries
`version` and `parentId` for exactly that.

---

## What is recorded at each step

| Step | Recorded |
|---|---|
| Sent | `termsHash`, `expiresAt` (optional) |
| Viewed | `viewedByBrandAt` / `viewedByCreatorAt`, first read only |
| Accepted | `brandSignedAt` / `creatorSignedAt`, `ipBrand` / `ipCreator` |
| Signed | Both acceptances present; status moves inside one locked transaction |
| Declined | `declineReason` |

### The hash

`termsHash` is SHA-256 over the title, body, amount, currency, dates and terms
object, taken at the moment the contract is sent. Acceptance recomputes it and
refuses if it differs.

Editing is already refused after DRAFT, so this check should never fire — which
is the reason to have it. Without it, "they accepted these terms" rests on the
edit rules being correct forever. With it, a divergence is detectable rather
than merely improbable.

Deliberately **not** hashed: timestamps and view markers. They change without
the deal changing, and a hash that cried wolf would stop being checked.

### Viewing

Recorded on a genuine read by the party who did not send it, once. A brand
opening its own draft is not the other side viewing it. The sender's real
question is "have they looked at it", and the answer has to come from a read
rather than be inferred from a status.

### Expiry

Optional. Checked when acceptance is attempted rather than by a scheduler:
there is no job runner in this application, and a deadline that only takes
effect when some background process happens to run is a deadline that can be
accepted past.

---

## Commercial integrity

The contract cannot disagree with the deal. Enforced on create **and** on edit,
because a check only on create is one PUT away from meaning nothing:

- Contract `totalAmount` must equal the application's `agreedAmount`
- A contract can only be attached to a campaign the brand owns
- Before funding, `READY_TO_FUND` requires milestones to sum to the agreed
  amount

The authoritative number is the **accepted offer**. Everything else agrees with
it or is refused.

---

## Signature abstraction

There is no `SignatureProvider` interface yet, and adding one now would be an
abstraction over a single implementation with no second case to shape it.

What exists is an acceptance record: who, when, from what IP, over which hash.
If an external provider is adopted, that record is what it would replace, and
the seam is `contracts.service.accept`.

**External e-signature is not integrated.** No provider is configured, and none
is faked.

---

## What still needs a lawyer

- Whether the acceptance record suffices as evidence of agreement in India
- Whether IP and user-agent capture is appropriate to retain, and for how long
- Whether the contract body template needs mandatory clauses
- What happens to contract records under an account deletion request
