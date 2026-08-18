import { validateEnv } from '../env.validation';

/**
 * A misconfigured rate must stop the boot, not the first funding: escrows
 * snapshot the rate, so anything funded in between keeps the wrong price
 * permanently.
 */
const base = () => ({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'a-sufficiently-long-test-secret-value-1234567890',
});

describe('PLATFORM_FEE_BPS validation', () => {
  it('is optional, so an existing deployment keeps its economics untouched', () => {
    expect(() => validateEnv(base())).not.toThrow();
  });

  it('accepts a whole number of basis points', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '250' })).not.toThrow();
  });

  it('refuses a fractional rate', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '2.5' })).toThrow(/whole number/);
  });

  it('refuses a non-numeric rate', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '5%' })).toThrow(/whole number/);
  });

  it('refuses a rate that is almost certainly a typo', () => {
    // 5000 bps is 50% — the shape of someone typing basis points as percent.
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '5000' })).toThrow(/maximum/);
  });
});
