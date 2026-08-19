import type { Metadata } from "next";

import { Grid, Item, PageShell } from "@/components/PageShell";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Escrow-protected payments, campaign milestones, creator reputation built from settled deals, and account security controls.",
};

/**
 * Every line here describes something the platform does today.
 *
 * Where something is planned rather than shipped it says so in the same
 * sentence, because a roadmap item phrased in the present tense is just a
 * false claim with a longer half-life.
 */
export default function FeaturesPage() {
  return (
    <PageShell
      eyebrow="Product"
      title="Everything needed for trusted creator collaborations"
      intro="Instilify holds the money, tracks the work, and records what actually happened — so neither side has to take the other on faith."
    >
      <Grid>
        <Item title="Secure escrow">
          A brand funds escrow before the work starts, and the creator can see that it is funded.
          Money is released against approved milestones rather than on request, and a cancellation
          settles pro-rata — what was delivered is paid for, the rest returns to the brand.
        </Item>

        <Item title="Campaign management">
          Campaigns carry milestones, deliverables and approvals. A creator submits work against a
          milestone, the brand approves or asks for a revision, and the release follows the
          approval rather than a conversation.
        </Item>

        <Item title="Creator profiles">
          Profiles carry the information a brand needs to shortlist, plus the collaboration history
          that accumulates on the platform. Audience figures are self-reported today and shown as
          such — verified social data is on the roadmap, not shipped.
        </Item>

        <Item title="Verified earnings">
          A creator can generate a shareable proof of what they have actually earned through
          completed collaborations, and revoke it at any time. It is derived from settled payments,
          not from anything typed into a profile.
        </Item>

        <Item title="Reputation from settled deals">
          Trust scores are computed from completed collaborations, cancellation rate, dispute rate
          and payment timeliness. They describe what happened to money, which is why a follower
          count cannot move them.
        </Item>

        <Item title="Cancellations and disputes">
          Either side can propose ending a deal, and it takes both to agree. Where a dispute is
          raised instead, staff review it before anything moves — and both outcomes are recorded
          against the parties&rsquo; histories.
        </Item>

        <Item title="Invoices and receipts">
          Invoices between the two parties, and signed receipts for what escrow actually paid out,
          including the platform fee that was charged on the deal.
        </Item>

        <Item title="Account security">
          Two-factor authentication with recovery codes, a list of signed-in devices you can revoke
          individually or all at once, and a second confirmation before anything sensitive — such
          as changing where your payouts are sent.
        </Item>
      </Grid>
    </PageShell>
  );
}
