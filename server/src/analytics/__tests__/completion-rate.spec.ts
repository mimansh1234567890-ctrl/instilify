import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * A rate over no deals is undefined, and zero is not the neutral reading.
 *
 * `getCreatorDashboard` returned `completionRate: 0` for a creator with no
 * deals, and `creator-performance.tsx` rendered it as "0% Completion". That
 * says a person fails everything, on their own performance screen, and it is
 * the same figure a brand weighs before hiring them — a creator who has
 * finished no deals has not failed any.
 *
 * `gamification` had already learned this and says so in its own comments;
 * this was the one path the lesson had not reached, and the one the app
 * actually reads.
 */

const ROOT = join(__dirname, '..', '..', '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

describe('completionRate with no deals', () => {
  it('is null on the server, not zero', () => {
    const src = read('server/src/analytics/analytics.service.ts');
    const block = src.slice(src.indexOf('const completionRate'), src.indexOf('const completionRate') + 220);

    expect(block).toContain(': null');
    // The specific regression: the ternary falling back to a number.
    expect(block).not.toMatch(/:\s*0\s*;/);
  });

  it('is an em dash on the screen, not 0%', () => {
    const src = read('app/creator-performance.tsx');
    expect(src).not.toContain('completionRate ?? 0');
    expect(src).toMatch(/completionRate != null \? `\$\{d\.completionRate\}%` : '—'/);
  });

  it('leaves earnings at zero, because a sum over no deals really is zero', () => {
    // The distinction the fix turns on, pinned so the next person does not
    // "helpfully" null everything on the screen.
    const src = read('server/src/analytics/analytics.service.ts');
    expect(src).toContain('const earned = totalEarned._sum.amount ?? 0n;');
  });
});
