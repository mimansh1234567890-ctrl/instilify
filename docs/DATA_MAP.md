# Data Map

What personal data Instilify stores, where, and how a user's rights over it are
served. This is an engineering record to support a privacy review — **it is not
a legal compliance statement, and the areas needing professional review are
listed at the end.**

## Personal data held

| Data | Where | Notes |
|---|---|---|
| Name, email, handle, avatar, bio | `User` | email and handle are unique |
| Password hash | `User.passwordHash` | argon2/bcrypt; never returned by any endpoint |
| Role, provider, providerId | `User` | auth metadata |
| Push token | `User.pushToken` | device delivery target |
| Last seen, timestamps | `User` | |
| Creator profile: niche, rates, follower counts, social handles | `CreatorProfile` | |
| Brand profile | `BrandProfile` | |
| Consent records | `ConsentRecord` | versioned, per document |
| Refresh tokens | `RefreshToken` | stored as SHA-256, never plaintext |
| Financial records | `Wallet`, `Transaction`, `Escrow`, `Withdrawal`, `Invoice`, `LedgerEntry` | minor units; retained for the books |
| Messages | `Message`, `ConversationMember` | between parties to a conversation |
| Campaign activity | `Campaign`, `CampaignApplication`, `Contract`, `Dispute` | |
| Audit trail | `AuditLog` | who did what, with IP and user agent |

## Rights, and how they are served

- **Access / export** — `GET /account/export` returns everything held about the
  caller as one JSON document, selected relation by relation so another party's
  PII cannot leak in, and never the password hash. Verified live.
- **Deletion** — `DELETE /account` tombstones the row: every PII field is
  overwritten, email and handle are freed with a random token, all sessions are
  revoked, social handles are cleared. The row itself is kept because ledger
  entries, transactions and invoices reference it and must survive for the books
  and for the other party's records. Refused while money is unsettled (available
  balance, funded escrow either side) or a dispute is open, so deletion cannot be
  used to walk away from a balance. Verified live: the session is refused the
  instant the account is tombstoned.
- **Consent** — recorded at registration for `terms` and `privacy` as versioned
  events (`ConsentRecord`), so a changed document can require fresh consent by
  comparing versions. `GET /account/consents` shows current status;
  `POST /account/consents` records a new acceptance.

## Retention

- Financial records are retained after account deletion, in anonymised form
  (the user row is tombstoned but referenced rows persist). This is deliberate:
  a ledger cannot have holes, and the counterparty's records must stay whole.
- Refresh tokens are retained after rotation/revocation (marked `revokedAt`) so
  a replayed token is detectable; they carry no PII, only a hash.
- No automatic purge of old audit logs or messages is implemented yet.

## Areas requiring professional/legal review — not resolved by code

- **Lawful basis and retention periods** for keeping financial and audit records
  after deletion. The engineering choice (keep for ledger integrity) needs a
  documented legal basis and a defined retention window.
- **India DPDP Act** obligations: notice, consent granularity, grievance
  mechanism, data-fiduciary duties. Consent is captured; whether its granularity
  and the notice meet the Act is a legal question.
- **Cross-border transfer** if any processor (email, payments, object storage,
  error monitoring) is outside India.
- **Children's data** — there is no age gate.
- **Marketing consent** is modelled (`marketing` is a supported consent type)
  but no marketing send path exists yet; if one is built it must honour it.
- **Right to rectification and objection** beyond profile editing.
- **Breach-notification process** — an operational and legal requirement, not a
  code feature.

Nothing here should be read as a claim that Instilify is compliant with any
particular regime. It is a description of what the system does, provided so that
someone qualified can assess the gap.
