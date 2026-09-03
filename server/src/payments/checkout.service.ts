import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EscrowStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { WalletService } from '../wallet/wallet.service';

/**
 * The step between "escrow created" and "the brand can actually pay".
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `fundEscrow` creates the Cashfree order and hands back
 * `payment_session_id`. The app stored it and nothing opened it: there is no
 * Cashfree SDK in `package.json` and the server offered no other way in. So
 * every deal reached `PENDING_PAYMENT` and stopped there. The audit called
 * payment an external blocker; it was also a missing page.
 *
 * ── Why a page we serve, rather than a native SDK ─────────────────────
 *
 * Cashfree's checkout is opened by their own JavaScript SDK, which takes the
 * session id. Three ways to reach it:
 *
 *   1. Their native SDK — a native module. Cannot run in Expo Go, needs an
 *      EAS build per platform, and is a second integration to maintain.
 *   2. Construct their hosted URL ourselves. Their bundle does contain
 *      `{base}/pg/view/sessions/checkout`, but how a session is attached to it
 *      is an internal detail of their SDK and theirs to change. Copying it
 *      would be inventing a contract.
 *   3. Serve one page that runs their published SDK. Their contract, our
 *      page, and the same URL works in a browser tab, a WebView, and the
 *      system browser on both mobile platforms.
 *
 * Three, for the reason that decides it: one mechanism for web, iOS and
 * Android, and the only thing we depend on is the SDK Cashfree publishes.
 *
 * ── Why the link is signed rather than authenticated ──────────────────
 *
 * A browser tab does not carry the app's bearer token. The same problem the
 * receipt and agreement pages already solved here, solved the same way: a
 * short-lived HMAC over the escrow id. Ten minutes, because it exists to
 * survive the walk from a button to a payment page and nothing longer.
 */
@Injectable()
export class CheckoutService {
  /** Long enough to open a page and pay; short enough that a leaked URL dies. */
  static readonly TTL_SECONDS = 600;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private wallet: WalletService,
  ) {}

  /**
   * A different prefix from the receipt and agreement links.
   *
   * Without it a receipt link could be replayed as a checkout link and the
   * signature would verify — the same secret over the same escrow id.
   */
  private sign(escrowId: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    return createHmac('sha256', secret).update(`checkout:${escrowId}:${expires}`).digest('hex');
  }

  private verify(escrowId: string, expires: string, signature: string): void {
    const exp = Number(expires);
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
      throw new BadRequestException('This payment link has expired. Open the deal for a new one.');
    }
    const a = Buffer.from(this.sign(escrowId, exp));
    const b = Buffer.from(signature ?? '');
    // Constant time: a plain === leaks the signature a character at a time.
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NotFoundException('Not found');
    }
  }

  /**
   * A link the brand on this escrow can open to pay.
   *
   * Refuses anything already funded. A second payment on a funded escrow is
   * money the platform would have to give back, and the cheapest place to
   * stop it is before a payment page exists.
   */
  async linkFor(escrowId: string, userId: string) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: { id: true, brandId: true, status: true, amount: true, currency: true },
    });
    // Same refusal for someone else's escrow as for one that does not exist.
    if (!escrow || escrow.brandId !== userId) throw new NotFoundException('Escrow not found');

    if (escrow.status !== EscrowStatus.PENDING_PAYMENT) {
      throw new BadRequestException(
        escrow.status === EscrowStatus.FUNDED
          ? 'This escrow is already funded.'
          : `This escrow is ${escrow.status.toLowerCase().replace(/_/g, ' ')} and cannot be paid.`,
      );
    }

    const expires = Math.floor(Date.now() / 1000) + CheckoutService.TTL_SECONDS;
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    return {
      url: `${base}/api/pay/${escrowId}?expires=${expires}&signature=${this.sign(escrowId, expires)}`,
      expiresAt: new Date(expires * 1000).toISOString(),
      amountMinor: escrow.amount.toString(),
      currency: escrow.currency,
    };
  }

  /**
   * The page itself, opened by whoever holds the link.
   *
   * The session is minted server-side from the escrow's own funding key and
   * never accepted from the query: a client-supplied session would let
   * somebody point this page at an order they created themselves, and the
   * page would happily take their money into it.
   */
  async renderCheckout(escrowId: string, expires: string, signature: string): Promise<string> {
    this.verify(escrowId, expires, signature);

    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true, brandId: true, status: true, amount: true, currency: true,
        campaign: { select: { title: true } },
      },
    });
    if (!escrow) throw new NotFoundException('Not found');

    if (escrow.status !== EscrowStatus.PENDING_PAYMENT) {
      return this.page({
        title: 'Nothing to pay',
        body:
          escrow.status === EscrowStatus.FUNDED
            ? 'This escrow has already been funded. You can close this page.'
            : `This escrow is ${escrow.status.toLowerCase().replace(/_/g, ' ')}, so there is nothing to pay.`,
      });
    }

    /**
     * The session is minted here, not stored.
     *
     * Cashfree sessions expire, so a stored one is a link that works until it
     * quietly does not. `paymentSessionFor` calls the provider with the
     * escrow's own funding key, which is the same move `fundEscrow`'s retry
     * branch makes — the provider sees the order it already has rather than a
     * second one.
     */
    let session: string;
    try {
      session = await this.wallet.paymentSessionFor(escrowId, escrow.brandId);
    } catch (e) {
      // A provider that will not open an order is not something to render a
      // spinner over. Say what happened and that no money moved.
      return this.page({
        title: 'This payment could not be opened',
        body: `${e instanceof Error ? e.message : 'The payment session could not be created.'} Nothing has been charged.`,
      });
    }

    const mode = this.config.get<string>('CASHFREE_ENV', 'sandbox') === 'production'
      ? 'production'
      : 'sandbox';
    const returnUrl = this.config.get<string>('CASHFREE_RETURN_URL') ?? '';
    const rupees = (Number(escrow.amount) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
    });

    return this.page({
      title: `Pay ₹${rupees}`,
      body: escrow.campaign?.title
        ? `Funding escrow for “${this.escape(escrow.campaign.title)}”.`
        : 'Funding escrow.',
      /**
       * Cashfree's own SDK, loaded from their CDN, with the contract read from
       * the SDK they publish: `load({mode})` then
       * `checkout({paymentSessionId, redirectTarget, returnUrl})`.
       *
       * `_self` rather than a modal: this page exists only to hand off, and a
       * modal inside a page nobody chose to be on is one frame too many. It
       * also means the back button behaves.
       *
       * Nothing here decides whether the payment succeeded. Cashfree's webhook
       * does, against our own record. The return URL brings a person back; it
       * is not evidence.
       */
      script: `
        (async function () {
          var el = document.getElementById('state');
          try {
            // Cashfree() is synchronous — window.Cashfree is a plain function.
            // checkout() is the one that returns a promise.
            var cashfree = Cashfree({ mode: ${JSON.stringify(mode)} });
            await cashfree.checkout({
              paymentSessionId: ${JSON.stringify(session)},
              redirectTarget: '_self'${returnUrl ? `,\n              returnUrl: ${JSON.stringify(returnUrl)}` : ''}
            });
          } catch (e) {
            el.textContent = 'The payment page could not be opened. Nothing has been charged — go back to the deal and try again.';
            el.className = 'err';
          }
        })();
      `,
    });
  }

  /** Escapes text that goes into the page. */
  private escape(s: string): string {
    return s.replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
    );
  }

  /**
   * The shell.
   *
   * Deliberately plain: it is on screen for a moment before Cashfree takes
   * over, and a page that spends that moment loading fonts is a page that
   * spends it looking broken.
   */
  private page(opts: { title: string; body: string; script?: string }): string {
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${this.escape(opts.title)}</title>
${opts.script ? '<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>' : ''}
<style>
  :root{color-scheme:dark}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#14100E;
       color:#EDE7E3;font:16px/1.6 system-ui,-apple-system,sans-serif;padding:2rem}
  .card{max-width:26rem;text-align:center}
  h1{font-size:1.5rem;margin:0 0 .5rem}
  p{color:#B5A9A1;margin:0 0 1rem}
  .err{color:#ff6b6b}
</style>
</head><body>
<div class="card">
  <h1>${this.escape(opts.title)}</h1>
  <p>${this.escape(opts.body)}</p>
  <p id="state">${opts.script ? 'Opening secure payment…' : ''}</p>
</div>
${opts.script ? `<script>${opts.script}</script>` : ''}
</body></html>`;
  }
}
