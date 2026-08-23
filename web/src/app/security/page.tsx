import type { Metadata } from "next";

import { Grid, Item, PageShell } from "@/components/PageShell";

export const metadata: Metadata = {
  title: "Security",
  description:
    "Two-factor authentication, recovery codes, signed-in device management, step-up verification, and escrow-protected payments.",
};

/**
 * Only controls that are implemented and covered by tests.
 *
 * Deliberately claims no certification, no regulatory approval and no
 * "bank-grade" anything: those are either audits we have not had or phrases
 * that mean nothing, and a security page is the worst place to be loose.
 */
export default function SecurityPage() {
  return (
    <PageShell
      eyebrow="Security"
      title="What actually protects your account"
      intro="Each control below is implemented and covered by automated tests. Nothing here describes a plan."
    >
      <Grid>
        <Item title="Two-factor authentication">
          Time-based codes from any authenticator app. A code that has been used cannot be used
          again inside its own window, and repeated wrong codes lock the attempt rather than
          allowing an unlimited number of guesses.
        </Item>

        <Item title="Recovery codes">
          A set of single-use codes issued once when you turn two-factor on. We store only a hash,
          so they cannot be shown to you again — and replacing them invalidates the previous set
          immediately.
        </Item>

        <Item title="Signed-in devices">
          See everything currently able to reach your account, and sign out any of it. Revoking a
          device ends its session on the server, not just on the screen — it has to sign in again
          from scratch.
        </Item>

        <Item title="Stolen credential detection">
          Sessions rotate their credentials as they are used. If an old one reappears, that means a
          copy is in circulation, and every session for the account is ended rather than guessing
          which one is yours.
        </Item>

        <Item title="Step-up verification">
          Sensitive actions ask you to confirm again, even while you are signed in. Turning off
          two-factor, replacing recovery codes, changing where your payouts are sent, downloading a
          copy of all your data and deleting your account each need a fresh confirmation, and a
          confirmation given for one of them will not authorise another.
        </Item>

        <Item title="Escrow protection">
          Campaign money is held until the work is approved. Releases, cancellations and refunds are
          all recorded in a double-entry ledger, and the balances are checked against those records
          rather than against a convenience column that could drift.
        </Item>
      </Grid>
    </PageShell>
  );
}
