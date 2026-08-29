/**
 * Backend the product can actually reach.
 *
 * 253 routes and 195 client methods, and 35 of those methods were called by no
 * screen at all — server capability the interface could not use. Most were
 * duplicates or genuinely internal; one was a promise to a user.
 *
 * The referral screen shares "use my referral code X when you sign up",
 * `POST /referrals/apply/:code` has always existed, and nothing in the app
 * called it or offered anywhere to type a code. Every referral anyone sent was
 * uncloseable, and the person who shared it was told they would be credited.
 *
 * This asserts the opposite of the usual guard: these have to be *present*.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
    return /\.tsx?$/.test(e.name) ? [full] : [];
  });
}

const source = walk('app')
  .concat(walk('components'))
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');

describe('capabilities a person can reach', () => {
  it.each([
    ['apply a referral code', 'applyReferralCode'],
    ['complete a follow-up', '/crm/activities/'],
    ['reach the payout account flow', '/payout-account'],
  ])('something in the app can %s', (_what, needle) => {
    expect(source.includes(needle)).toBe(true);
  });

  it('offers somewhere to type a referral code', () => {
    // The endpoint attributes the signed-in user, so the field lives on sign-up.
    expect(/placeholder="Referral code \(optional\)"/.test(source)).toBe(true);
  });
});
