/**
 * Claims the product is not in a position to make.
 *
 * The payment methods screen carried "256-bit AES encryption · PCI DSS Level 1
 * compliant · RBI regulated" under a lock icon. Two of those are
 * certifications a licensed entity holds, and nothing in this repository backs
 * either one for Instilify; the third describes an implementation it does not
 * have, because it stores no card, bank or UPI details at all — no column in
 * the schema holds an account number, an IFSC or a VPA.
 *
 * The same screen offered PayPal at "2% fee" and Wise at "0.5% fee".
 * `PayoutAccountDto` accepts a UPI VPA or an Indian account number with an
 * IFSC, and /payout-account offers exactly those two. The rails did not exist
 * and neither did the prices.
 *
 * A regulatory claim is the one kind of copy that cannot be walked back with
 * an apology, so it is asserted against rather than reviewed.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
    return /\.tsx$/.test(e.name) ? [full] : [];
  });
}

/** Comments explain what was removed; only what a person can read counts. */
function copy(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

const files = walk('app').concat(walk('components'));

describe('regulatory and provider claims', () => {
  const certifications: Array<[string, RegExp]> = [
    ['PCI DSS', /PCI[\s-]?DSS/i],
    ['RBI regulation', /RBI[\s-]?(regulated|licen[cs]ed|approved)/i],
    ['ISO 27001', /ISO[\s-]?27001/i],
    ['SOC 2', /SOC\s?2\b/i],
  ];

  it.each(certifications)('no screen claims %s', (_name, pattern) => {
    expect(files.filter((f) => pattern.test(copy(fs.readFileSync(f, 'utf8'))))).toEqual([]);
  });

  it('offers no payout rail the server cannot accept', () => {
    const rails = /\bPayPal\b|\bWise\b|\bPayoneer\b|\bStripe\b/;
    expect(files.filter((f) => rails.test(copy(fs.readFileSync(f, 'utf8'))))).toEqual([]);
  });
});

describe('the integrations list', () => {
  /**
   * Four rows sat in settings with no onPress and a hardcoded status:
   * "Instagram · Connected", "TikTok · Not connected". Both halves were
   * wrong. They went nowhere, and the words were string literals — the screen
   * told every account its Instagram was connected, including accounts that
   * had never connected anything.
   */
  const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');
  const settings = fs.readFileSync('app/settings.tsx', 'utf8');

  it('does not claim a platform is connected without asking the server', () => {
    expect(settings).not.toMatch(/sublabel:\s*'Connected'/);
    expect(settings).not.toMatch(/sublabel:\s*'Not connected'/);
  });

  it('sends the row somewhere that can actually connect one', () => {
    expect(settings).toContain("router.push('/connect-socials')");
  });

  it('tells a failed request apart from nothing being connected', () => {
    // Without this the row says "None connected yet" whenever the request
    // fails, which is the same fabrication in the other direction.
    expect(settings).toContain('socialsLoaded');
  });
});
