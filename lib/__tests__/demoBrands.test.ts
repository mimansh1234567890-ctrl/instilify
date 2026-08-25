/**
 * Demo data must not name a real company.
 *
 * Not a style rule. This platform's whole claim is that a deal recorded here
 * happened — so a campaign, an invoice, a payout or a chat thread carrying a
 * real company's name is asserting a commercial relationship that does not
 * exist, and it is indistinguishable on screen from one that does.
 *
 * These are not hypothetical. `constants/mockData.ts` is the offline fallback
 * the Campaigns tab renders when the API cannot be reached, and it listed
 * campaigns with budgets and progress attributed to Nike, Samsung, Adidas,
 * L'Oréal and Patagonia, plus a notification saying a Nike campaign had
 * credited ₹2,50,000 to the viewer's wallet. `prisma/seed.ts` went further: a
 * `verified: true` account named "Nike Marketing", companyName "Nike Inc.",
 * website nike.com, description "Just Do It." — one command away from any
 * database that seed is pointed at.
 *
 * Comments are exempt. Several files explain what they used to render, and
 * that history is worth keeping precisely because it names what went wrong.
 */

/* Paths are relative to the jest rootDir, which is the repo root — the same
   way trust.test.ts reads its files. `path` and `__dirname` are not typed in
   this project, and a test that uses them passes jest (which transpiles
   without typechecking) while failing tsc. */
const fs = jest.requireActual<{ readFileSync(p: string, encoding: string): string }>('fs');
const source = (f: string) => fs.readFileSync(f, 'utf8');

/** Files whose contents reach a screen or a database. */
const DATA_FILES = [
  'constants/mockData.ts',
  'server/prisma/seed.ts',
];

const REAL_COMPANIES = [
  'Nike', 'Adidas', 'Puma', 'Samsung', 'Apple', 'Patagonia', 'Zara',
  'Sephora', 'Zomato', 'Swiggy', 'Myntra', 'Flipkart', 'Amazon',
  'Coca-Cola', 'Pepsi', 'Reliance', 'Tata', 'Riot Games',
];

/**
 * Strip block and line comments: the history in them is deliberate.
 *
 * The line-comment pass has to ignore `://`, or it eats the rest of every URL
 * — which is how the first run of this file reported "https:" as a website
 * that was not an example domain.
 */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

describe('demo data names no real company', () => {
  for (const file of DATA_FILES) {
    it(`${file} is free of them`, () => {
      const body = code(source(file));
      const found = REAL_COMPANIES.filter((name) =>
        new RegExp(`\\b${name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i').test(body),
      );
      expect(found).toEqual([]);
    });
  }

  it('the seeded brand account is not marked verified under a borrowed name', () => {
    const seed = code(source('server/prisma/seed.ts'));
    // A verified badge on a brand is the platform vouching for who they are.
    const brandBlock = /prisma\.user\.upsert\(\{[\s\S]*?role: UserRole\.BRAND[\s\S]*?\}\)/.exec(seed);
    expect(brandBlock).not.toBeNull();
    for (const name of REAL_COMPANIES) {
      expect(brandBlock![0]).not.toMatch(new RegExp(`\\b${name}\\b`, 'i'));
    }
  });

  it('points its demo website at a reserved example domain', () => {
    const seed = code(source('server/prisma/seed.ts'));
    const sites = [...seed.matchAll(/website:\s*'([^']*)'/g)].map((m) => m[1]);
    for (const site of sites) {
      if (!site) continue;
      expect(site).toMatch(/example\.(com|org|net)/);
    }
  });
});
