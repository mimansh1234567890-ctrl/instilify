import type { Metadata } from "next";

import { Item, PageShell } from "@/components/PageShell";
import { contact } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms",
  description:
    "The rules for using Instilify: accounts, collaborations, escrow, fees, cancellations and disputes.",
};

/**
 * Describes the behaviour the software actually enforces.
 *
 * Where a rule is implemented — escrow funded before work starts, pro-rata
 * settlement on cancellation, staff review on a dispute — it says so plainly.
 * It claims no regulatory status, because we hold none.
 */
export default function TermsPage() {
  return (
    <PageShell
      eyebrow="Legal"
      title="Terms of use"
      intro="What you agree to by using Instilify, and what we do in return. These describe how the product actually behaves."
    >
      <div className="flex flex-col gap-5">
        <Item title="Your account">
          One account per person or business, with accurate details. You are responsible for what
          happens under it, which is why we give you two-factor authentication, a list of signed-in
          devices and a way to end any of them. Tell us if you think someone else has access.
        </Item>

        <Item title="What Instilify is">
          A platform where brands and creators agree paid collaborations and where the payment is
          held until the work is approved. We are not a party to your collaboration and we do not
          employ creators. The agreement about the work is between the two of you; what we operate
          is the process and the payment.
        </Item>

        <Item title="Collaborations">
          A brand publishes a campaign, a creator applies or is invited, and both sides agree an
          amount before any money moves. Work is submitted against milestones and the brand approves
          or asks for a revision. Both sides are expected to deliver what they agreed and to respond
          within a reasonable time.
        </Item>

        <Item title="Escrow and payment">
          The brand funds escrow before the work starts. The money is held and released as
          milestones are approved. A creator must register a payout destination before withdrawing,
          and that change requires a second confirmation even while signed in. We do not release
          money on request alone.
        </Item>

        <Item title="Fees">
          Instilify charges a platform fee on the amount funded into escrow. The fee is fixed when
          the deal is funded, so a later change to our rates does not reprice a collaboration
          already running, and it appears on the receipt for that deal.
        </Item>

        <Item title="Cancellations">
          Either side can propose ending a deal, and it takes the other side&rsquo;s agreement. What
          was already released stays with the creator, the platform fee is settled pro-rata against
          that part, and the remainder returns to the brand. Nothing is settled by one side deciding
          alone.
        </Item>

        <Item title="Disputes">
          Where the two sides cannot agree, either can raise a dispute. Instilify staff review it
          and decide how the held funds are settled. That decision is recorded against both
          parties&rsquo; histories, which is what makes a pattern of disputes visible to future
          counterparties.
        </Item>

        <Item title="Acceptable use">
          No misrepresenting your audience or your identity, no using the platform to arrange
          payment for work agreed elsewhere in order to avoid fees, and no content that is unlawful
          or that you do not have the rights to. We can suspend an account that does these things.
        </Item>

        <Item title="What we do not promise">
          That you will find collaborations, that a campaign will perform, or that a counterparty
          will behave well. We hold and settle the money and we record what happened; we do not
          guarantee the outcome of anyone&rsquo;s marketing.
        </Item>

        <Item title="Contact">
          Questions about these terms:{" "}
          <a href={contact.support} className="text-[#E9A13B] hover:underline">
            support@instilify.com
          </a>
          .
        </Item>
      </div>
    </PageShell>
  );
}
