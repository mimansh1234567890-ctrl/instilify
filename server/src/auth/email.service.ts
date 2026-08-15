import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

/**
 * Escapes a value before it is interpolated into an HTML email.
 *
 * `name` came straight from registration into the markup, so a display name
 * containing tags became part of the message. Mail clients strip scripts, so
 * this is not stored XSS — it is worse in a quieter way: an attacker picks a
 * name that renders as a link or a "your account was suspended" banner, and it
 * arrives inside a real, correctly-signed Instilify email. The most convincing
 * phishing is the kind sent by the real sender.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Injectable()
export class EmailService {
  private transporter: nodemailer.Transporter;

  constructor(private config: ConfigService) {
    const user = config.get<string>('SMTP_USER', '');
    const port = Number(config.get('SMTP_PORT', 587));
    this.transporter = nodemailer.createTransport({
      host: config.get('SMTP_HOST', 'smtp.gmail.com'),
      port,
      // 465 is implicit TLS; 587 and 1025 upgrade with STARTTLS or run plain.
      secure: port === 465,
      /**
       * Only authenticate when there is something to authenticate with.
       *
       * This passed `user: ''` unconditionally, so nodemailer advertised AUTH
       * with empty credentials and a server that does not want authentication
       * — a local mail catcher, or a relay on an allow-listed IP — refused the
       * message. It is also why nothing could ever be sent in development:
       * there was no way to run this without real credentials, so the whole
       * email path went unobserved.
       */
      ...(user && { auth: { user, pass: config.get<string>('SMTP_PASS', '') } }),
    });
  }

  /** Whether mail can actually leave. Used by the health probe. */
  isConfigured(): boolean {
    return !!this.config.get('SMTP_HOST');
  }

  /** Proves the transport can reach its server, without sending anything. */
  verify(): Promise<true> {
    return this.transporter.verify();
  }

  async sendOTP(email: string, otp: string, name?: string) {
    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0c0c1d; color: #e8e8f0; margin: 0; padding: 0; }
        .container { max-width: 480px; margin: 0 auto; padding: 40px 30px; }
        .logo { text-align: center; margin-bottom: 32px; }
        .logo-text { font-size: 28px; font-weight: 800; color: #e8e8f0; }
        .logo-accent { color: #7c5cfc; }
        .card { background: #14142e; border-radius: 20px; padding: 32px; border: 1px solid #1e1e3a; }
        .title { font-size: 20px; font-weight: 700; margin: 0 0 8px 0; }
        .desc { color: #8888aa; font-size: 14px; line-height: 22px; margin: 0 0 24px 0; }
        .otp-box { text-align: center; background: #1a1a36; border-radius: 16px; padding: 24px; margin-bottom: 24px; border: 1px solid #2a2a4a; }
        .otp-code { font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #7c5cfc; font-family: monospace; }
        .footer { text-align: center; color: #555577; font-size: 12px; margin-top: 32px; line-height: 18px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="logo">
          <span class="logo-text">Insti<span class="logo-accent">lify</span></span>
        </div>
        <div class="card">
          <h2 class="title">Password Reset</h2>
          <p class="desc">Hi ${escapeHtml(name || 'there')}! We received a request to reset your password. Use this code to continue:</p>
          <div class="otp-box">
            <div class="otp-code">${escapeHtml(otp)}</div>
          </div>
          <p class="desc">This code expires in <strong style="color: #e8e8f0;">10 minutes</strong>. If you didn't request this, you can safely ignore this email.</p>
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} Instilify &bull; Where Influence Meets Intelligence
        </div>
      </div>
    </body>
    </html>`;

    await this.transporter.sendMail({
      from: `"Instilify" <${this.config.get('SMTP_FROM', 'noreply@instilify.com')}>`,
      to: email,
      // Not in the subject: notification previews render it on a locked
      // screen, so anyone holding the phone can reset the password without
      // unlocking it.
      subject: 'Your Instilify password reset code',
      html,
    });
  }

  /**
   * Tells someone a deal moved while they were not looking.
   *
   * The whole marketplace ran on in-app notifications, which only work for
   * people who open the app — and nobody opens a marketplace app daily until
   * it has already made them money. A brand did not learn a creator had
   * applied; a creator did not learn they had been paid. Both sides waited on
   * each other and the deal simply stopped.
   *
   * One template for every deal event, on purpose: eight bespoke emails would
   * drift apart, and the thing that matters is that the message is true and
   * arrives, not that it is individually art-directed.
   */
  async sendDealEvent(
    email: string,
    payload: { name: string; title: string; body: string; actionLabel?: string; actionUrl?: string },
  ) {
    const { name, title, body, actionLabel, actionUrl } = payload;
    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: -apple-system, sans-serif; background: #0c0c1d; color: #e8e8f0; margin: 0; padding: 0; }
        .container { max-width: 480px; margin: 0 auto; padding: 40px 30px; }
        .logo { text-align: center; margin-bottom: 32px; }
        .logo-text { font-size: 28px; font-weight: 800; color: #e8e8f0; }
        .logo-accent { color: #7c5cfc; }
        .card { background: #14142e; border-radius: 20px; padding: 32px; border: 1px solid #1e1e3a; }
        .title { font-size: 20px; font-weight: 700; margin: 0 0 12px 0; }
        .desc { color: #8888aa; font-size: 14px; line-height: 22px; }
        .cta { display: inline-block; margin-top: 20px; background: #7c5cfc; color: #ffffff;
               text-decoration: none; padding: 12px 22px; border-radius: 10px; font-weight: 700; font-size: 14px; }
        .footer { text-align: center; color: #555577; font-size: 12px; margin-top: 32px; line-height: 18px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="logo">
          <span class="logo-text">Insti<span class="logo-accent">lify</span></span>
        </div>
        <div class="card">
          <h2 class="title">${escapeHtml(title)}</h2>
          <p class="desc">Hi ${escapeHtml(name || 'there')},</p>
          <p class="desc">${escapeHtml(body)}</p>
          ${actionUrl ? `<a class="cta" href="${escapeHtml(actionUrl)}">${escapeHtml(actionLabel || 'Open Instilify')}</a>` : ''}
        </div>
        <div class="footer">
          You are getting this because you are part of a deal on Instilify.<br />
          &copy; ${new Date().getFullYear()} Instilify
        </div>
      </div>
    </body>
    </html>`;

    await this.transporter.sendMail({
      from: `"Instilify" <${this.config.get('SMTP_FROM', 'noreply@instilify.com')}>`,
      to: email,
      subject: title,
      html,
    });
  }

  async sendWelcome(email: string, name: string) {
    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: -apple-system, sans-serif; background: #0c0c1d; color: #e8e8f0; margin: 0; padding: 0; }
        .container { max-width: 480px; margin: 0 auto; padding: 40px 30px; }
        .logo { text-align: center; margin-bottom: 32px; }
        .logo-text { font-size: 28px; font-weight: 800; color: #e8e8f0; }
        .logo-accent { color: #7c5cfc; }
        .card { background: #14142e; border-radius: 20px; padding: 32px; border: 1px solid #1e1e3a; }
        .title { font-size: 22px; font-weight: 700; margin: 0 0 12px 0; }
        .desc { color: #8888aa; font-size: 14px; line-height: 22px; }
        .footer { text-align: center; color: #555577; font-size: 12px; margin-top: 32px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="logo">
          <span class="logo-text">Insti<span class="logo-accent">lify</span></span>
        </div>
        <div class="card">
          <h2 class="title">Welcome to Instilify! 🎉</h2>
          <p class="desc">Hi ${escapeHtml(name)},</p>
          <p class="desc">Your account has been created. You're now part of the most intelligent creator commerce platform.</p>
          <p class="desc">Complete your profile to start discovering opportunities.</p>
        </div>
        <div class="footer">&copy; ${new Date().getFullYear()} Instilify</div>
      </div>
    </body>
    </html>`;

    await this.transporter.sendMail({
      from: `"Instilify" <${this.config.get('SMTP_FROM', 'noreply@instilify.com')}>`,
      to: email,
      subject: 'Welcome to Instilify! 🚀',
      html,
    });
  }
}
