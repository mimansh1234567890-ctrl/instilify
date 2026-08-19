import type { Metadata } from "next";

import { Item, PageShell } from "@/components/PageShell";
import { contact } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What Instilify collects, why, who it is shared with, and how to get it deleted.",
};

/**
 * Written from what the software actually stores and sends.
 *
 * Every category below corresponds to something in the schema or an outbound
 * call that exists: profile fields, campaign and payment records, device
 * sessions, push tokens, and the payment provider. Nothing here describes a
 * practice we have not implemented, and nothing claims a certification.
 */
export default function PrivacyPage() {
  return (
    <PageShell
      eyebrow="Legal"
      title="Privacy"
      intro="What we collect, why we hold it, and what you can ask us to remove. Written against what the product actually does rather than a template."
    >
      <div className="flex flex-col gap-5">
        <Item title="What we collect">
          The account details you give us — name, email, phone and the profile you build. The
          collaborations you take part in: campaigns, applications, messages, deliverables and their
          approvals. The payment records that result: what was funded into escrow, what was
          released, what was refunded and what fee was charged. Technical records of the devices
          signed in to your account, which is what makes it possible to show you that list and let
          you revoke one.
        </Item>

        <Item title="What we do not collect">
          We do not hold your bank credentials or card details. Payout details are passed to our
          payment provider and we keep only the reference they return. We have no integration with
          Instagram, YouTube, TikTok or any other social platform, so we do not read your audience
          data — figures on a creator profile are self-reported by that creator.
        </Item>

        <Item title="Why we hold it">
          To run the collaboration and to settle the money: matching a payment to a campaign,
          releasing escrow against an approved milestone, producing an invoice, and resolving a
          dispute if one is raised. Financial records are also kept because we have to be able to
          show what happened to money after the fact.
        </Item>

        <Item title="Who we share it with">
          Our payment provider, to move money and register a payout destination. Our email and
          push-notification providers, to reach you. Our hosting, storage and error-reporting
          providers, which process data on our behalf. The other party to a collaboration sees what
          the collaboration requires — your profile, your submissions and your side of the
          conversation. We do not sell your data.
        </Item>

        <Item title="How long we keep it">
          Your profile and collaboration history for as long as your account exists. Financial
          records for longer, because they are the record of a completed transaction and we cannot
          responsibly delete one side of a settled payment. Deleting your account removes your
          profile and personal details; it does not erase the ledger entries for money that already
          moved.
        </Item>

        <Item title="Your choices">
          You can edit your profile, revoke any signed-in device, turn notifications off, and delete
          your account from the app. Deletion is refused while money is still held in escrow for
          you — that has to be settled first, and the app tells you so rather than failing quietly.
        </Item>

        <Item title="Security">
          Two-factor authentication, single-use recovery codes, device session management and a
          second confirmation before sensitive changes such as moving your payout account. We make
          no claim to any certification or regulatory approval.
        </Item>

        <Item title="Contact">
          Questions about your data, or a request to remove it:{" "}
          <a href={contact.support} className="text-[#E9A13B] hover:underline">
            support@instilify.com
          </a>
          .
        </Item>
      </div>
    </PageShell>
  );
}
