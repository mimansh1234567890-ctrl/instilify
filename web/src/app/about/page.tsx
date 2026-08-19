import type { Metadata } from "next";

import { Grid, Item, PageShell } from "@/components/PageShell";

export const metadata: Metadata = {
  title: "About",
  description:
    "Instilify is building trusted infrastructure for creator commerce: escrow-protected payments and reputation earned from settled deals.",
};

/**
 * A vision page with no milestones, no funding and no customer count, because
 * none of those exist yet. What it can honestly describe is the problem and
 * the position taken on it.
 */
export default function AboutPage() {
  return (
    <PageShell
      eyebrow="About"
      title="Building trusted infrastructure for creator commerce"
      intro="Most of what goes wrong between a brand and a creator is not a disagreement about the work. It is that neither side can verify the other before committing."
    >
      <Grid>
        <Item title="The problem">
          A creator takes a brief on the promise of payment weeks later. A brand commits budget on
          follower numbers nobody has checked. Both are extending credit to a stranger, and when it
          goes wrong there is no record either of them can point to.
        </Item>

        <Item title="Our position">
          Trust should be a by-product of the transaction rather than something asserted before it.
          Money held in escrow removes the need for the creator to take the brand on faith, and a
          reputation computed from settled deals gives the brand something better than a follower
          count to look at.
        </Item>

        <Item title="Why India first">
          Payment delays are the defining complaint of the Indian creator economy, and it is a
          market where UPI and instant bank settlement make protected payouts practical rather than
          theoretical. Solving it here is a harder and more useful starting point than solving it
          somewhere payment already works.
        </Item>

        <Item title="What we are building toward">
          A record of a collaboration that both sides can rely on: what was agreed, what was
          delivered, what was paid, and what that says about working together again. Verified
          audience data and richer campaign reporting are the next steps, and they are not built
          yet.
        </Item>
      </Grid>
    </PageShell>
  );
}
