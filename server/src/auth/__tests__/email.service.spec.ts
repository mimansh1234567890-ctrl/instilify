import { EmailService } from '../email.service';

/**
 * A display name goes into HTML email markup.
 *
 * Mail clients strip scripts, so this is not stored XSS — it is worse in a
 * quieter way. An attacker picks a name that renders as a link, or as a "your
 * account was suspended" banner, and it arrives inside a real, correctly-signed
 * Instilify email. The most convincing phishing is the kind sent by the real
 * sender.
 */
function makeService() {
  const config = { get: (_k: string, d?: unknown) => d };
  const service = new EmailService(config as never);
  // Capture the message instead of sending it.
  const sent: any[] = [];
  (service as any).transporter = { sendMail: jest.fn((m: any) => { sent.push(m); return Promise.resolve({}); }) };
  return { service, sent };
}

const PAYLOAD = '<img src=x onerror="alert(1)">';

describe('names are escaped before they reach the markup', () => {
  it('escapes a name in the welcome email', async () => {
    const { service, sent } = makeService();
    await service.sendWelcome('a@example.com', PAYLOAD);
    expect(sent[0].html).not.toContain('<img src=x');
    expect(sent[0].html).toContain('&lt;img');
  });

  it('escapes a name in the OTP email', async () => {
    const { service, sent } = makeService();
    await service.sendOTP('a@example.com', '123456', PAYLOAD);
    expect(sent[0].html).not.toContain('<img src=x');
    expect(sent[0].html).toContain('&lt;img');
  });

  it('still renders an ordinary name readably', async () => {
    const { service, sent } = makeService();
    await service.sendWelcome('a@example.com', "Priya O'Brien");
    expect(sent[0].html).toContain('Priya O&#39;Brien');
  });

  it('leaves the surrounding template intact', async () => {
    const { service, sent } = makeService();
    await service.sendWelcome('a@example.com', 'Normal');
    expect(sent[0].html).toContain('<!DOCTYPE html>');
  });
});
