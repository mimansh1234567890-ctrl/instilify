# Staff operations

There is no admin UI, and one is not planned yet. Everything here is a command
run by a person with server access. That is deliberate for now — the operations
below move other people's money, and a half-built admin panel is a much larger
attack surface than a CLI nobody can reach over the internet.

## Granting staff

`ADMIN` is the only role that can resolve a dispute, and **there is no HTTP
route that grants it.** Registration explicitly refuses the role, so the only
way in is:

```
cd server
npm run grant-admin -- someone@instilify.com --reason "on-call for disputes, ticket OPS-14"
```

A reason is mandatory and audited. Run it against the database the API is
pointed at.

**Why this is a script and not an endpoint.** An endpoint that grants ADMIN is
a single request away from a total compromise, and it would have to be
protected by… an ADMIN check. The bootstrap problem is real, so it is solved
where an attacker cannot reach: the machine.

## Resolving a dispute

A dispute freezes its escrow — no release can happen while one is open, which
is the point. Staff award the remaining held amount:

- The award must dispose of **exactly** what the ledger says is held. Partial
  awards that leave money stranded are refused.
- **Instilify keeps no fee on a disputed deal.** The whole remaining hold is
  awarded, platform fee included.
- The creator's award credits their available balance and their wallet cache
  together; a brand refund goes back through the provider.

Evidence to read before deciding: the deal timeline
(`GET /campaigns/:id/timeline`) and every deliverable version with the comments
made on each (`GET /milestones/:id/deliverables`). Both are per-version, so
"what did they submit at each stage, and what was said about it" has an answer.

## What staff cannot do

Deliberately, and these are worth keeping:

- Move money outside a dispute award. There is no "adjust balance" anywhere.
- Set an application to VIEWED or NEGOTIATING. Both mean something actually
  happened.
- Fund or release an escrow on behalf of a brand.
- Read a conversation they are not a member of.

## Before there are real users

1. Grant ADMIN to exactly the people on call, and no one else.
2. Record who has it. There is no listing endpoint; `SELECT email FROM "User"
   WHERE role = 'ADMIN'` is the answer.
3. Revoke it the same way it was granted when someone rotates off.
4. Every grant, dispute action and money movement writes an audit row. That log
   is the only account of who did what — treat losing it as seriously as losing
   the ledger.
