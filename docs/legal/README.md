# Legal documents — DRAFTS, NOT LEGAL ADVICE

These are **starting drafts written by an engineer, not a lawyer.** They exist
because a payment aggregator will not onboard Instilify without them and
because Indian law requires some of them outright — not because they are ready
to publish.

**Before any of this goes live:**

1. An Indian lawyer with fintech/marketplace experience must review all three.
2. Every `[SQUARE BRACKET]` placeholder must be filled with real details.
3. The grievance officer must be a **real named person** who actually reads the
   inbox. Naming someone who does not is worse than having no policy.

**What they cover and why:**

| Document | Why it is needed |
|---|---|
| `terms-of-service.md` | The escrow relationship, who holds money and when, and what happens in a dispute. Without this the platform's role in holding funds is undefined. |
| `refund-and-cancellation.md` | Required by payment aggregators (Razorpay, Cashfree, PayU) during onboarding. Also what a customer is entitled to under consumer law. |
| `grievance-redressal.md` | **Legally required.** The IT Rules 2021 require an intermediary to publish a grievance officer's name and contact, and to acknowledge complaints within 24 hours and resolve within 15 days. |

**Deliberately not drafted here:** privacy policy. One partially exists in the
product (`app/privacy-settings.tsx` plus the data-export and deletion flows in
`server/src/account`), and a privacy policy must describe what the system
*actually* does with data — that needs `docs/DATA_MAP.md` read alongside a
lawyer, not a template.
