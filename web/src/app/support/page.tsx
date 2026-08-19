import type { Metadata } from "next";

import { Item, PageShell } from "@/components/PageShell";
import { contact } from "@/lib/site";

export const metadata: Metadata = {
  title: "Support",
  description: "How to reach Instilify, and what to include so we can help quickly.",
};

/**
 * A real address and honest expectations.
 *
 * Deliberately promises no response time we have not staffed for: a published
 * SLA nobody is on the hook for is the first promise a new product breaks.
 */
export default function SupportPage() {
  return (
    <PageShell
      eyebrow="Help"
      title="Support"
      intro="Email is the fastest way to reach us, and a person reads every message."
    >
      <div className="flex flex-col gap-5">
        <Item title="Get in touch">
          Write to{" "}
          <a href={contact.support} className="text-[#E9A13B] hover:underline">
            support@instilify.com
          </a>
          . We are a small team and we answer in order — we would rather not publish a response time
          we cannot yet stand behind.
        </Item>

        <Item title="If money is involved">
          Include the campaign and, if you have it, the escrow or payment reference from your
          receipt. That lets us look at the exact record rather than asking you to recount it. If
          escrow is holding funds, they stay held while we look — nothing is released or returned
          because a question was asked.
        </Item>

        <Item title="If you cannot sign in">
          If you have lost your authenticator, use one of the recovery codes you saved when you
          turned two-factor on. Each works once. If you have lost those too, write to us from the
          email address on the account and we will verify you another way — we cannot simply turn
          two-factor off on request, because that is exactly what an attacker would ask for.
        </Item>

        <Item title="If you think your account is compromised">
          Sign out every other device from Security settings, change your password, and replace your
          recovery codes. Then tell us, so we can look at what happened. Do this first — it takes
          effect immediately and does not wait on us.
        </Item>

        <Item title="Reporting a security issue">
          Write to{" "}
          <a href={contact.support} className="text-[#E9A13B] hover:underline">
            support@instilify.com
          </a>{" "}
          with the details and how to reproduce it. We will not pursue anyone who reports a genuine
          issue in good faith and gives us a chance to fix it first.
        </Item>
      </div>
    </PageShell>
  );
}
