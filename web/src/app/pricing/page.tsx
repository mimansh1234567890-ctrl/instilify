import type { Metadata } from "next";

import { Grid, Item, PageShell } from "@/components/PageShell";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Instilify charges a platform fee on payments processed through escrow. Final pricing is not published yet.",
};

/**
 * No numbers, on purpose.
 *
 * The fee is real — it is charged at funding and recorded on every deal — but
 * the published rate is a business decision that has not been made. Printing a
 * figure here to make the page look finished would be the one claim on this
 * site a visitor could hold us to.
 */
export default function PricingPage() {
  return (
    <PageShell
      eyebrow="Pricing"
      title="Pricing coming soon"
      intro="Instilify makes money when a collaboration completes, not before. The published rates are not final yet, so this page does not print numbers it would have to take back."
    >
      <Grid>
        <Item title="For creators">
          Creating a profile, browsing campaigns and applying to them is free. A platform fee is
          taken from a deal when it is funded, and it appears on the receipt for that deal — you
          can see exactly what was charged on what.
        </Item>

        <Item title="For brands">
          Campaign tools, milestone tracking, approvals and escrow-protected payments. The platform
          fee is charged on the amount funded into escrow, so what it costs scales with what you
          actually spend rather than with a seat count.
        </Item>

        <Item title="What we will not do">
          Charge for a deal that did not complete. If a campaign is cancelled after a partial
          release, the fee is settled pro-rata against the part that was actually paid, and the
          remainder returns to the brand.
        </Item>

        <Item title="When rates are published">
          They will appear here, with the terms that apply to deals funded after that date. Nothing
          on this page is a commitment to a specific rate yet.
        </Item>
      </Grid>
    </PageShell>
  );
}
