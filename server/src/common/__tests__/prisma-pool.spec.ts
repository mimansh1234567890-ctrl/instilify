import { POOL_DEFAULTS, withPoolSettings } from '../prisma.service';

const base = 'postgresql://user:pw@db.internal:5432/instilify?schema=public';

/**
 * Prisma sizes its pool per process from the CPU count, which is fine for one
 * server and a trap for several. These pin the behaviour that replaced it.
 */
describe('connection pool settings', () => {
  it('states a limit rather than inheriting the per-CPU default', () => {
    const url = new URL(withPoolSettings(base));
    expect(url.searchParams.get('connection_limit')).toBe(
      String(POOL_DEFAULTS.DEFAULT_CONNECTION_LIMIT),
    );
  });

  it('sets a pool timeout', () => {
    const url = new URL(withPoolSettings(base));
    expect(url.searchParams.get('pool_timeout')).toBe(
      String(POOL_DEFAULTS.DEFAULT_POOL_TIMEOUT_SECONDS),
    );
  });

  it('takes the configured values when given', () => {
    const url = new URL(withPoolSettings(base, { connectionLimit: '5', poolTimeout: '3' }));
    expect(url.searchParams.get('connection_limit')).toBe('5');
    expect(url.searchParams.get('pool_timeout')).toBe('3');
  });

  it('never overrides a limit the operator already set', () => {
    // Someone running PgBouncer wants Prisma's own pool small; their value wins.
    const tuned = `${base}&connection_limit=2`;
    const url = new URL(withPoolSettings(tuned, { connectionLimit: '50' }));
    expect(url.searchParams.get('connection_limit')).toBe('2');
  });

  it('ignores a nonsensical configured value rather than passing it through', () => {
    for (const bad of ['0', '-1', 'ten', '2.5', '']) {
      const url = new URL(withPoolSettings(base, { connectionLimit: bad }));
      expect(url.searchParams.get('connection_limit')).toBe(
        String(POOL_DEFAULTS.DEFAULT_CONNECTION_LIMIT),
      );
    }
  });

  it('allows a zero pool timeout, which means wait forever', () => {
    // Distinct from unset: some deployments genuinely want unbounded waiting.
    const url = new URL(withPoolSettings(base, { poolTimeout: '0' }));
    expect(url.searchParams.get('pool_timeout')).toBe('0');
  });

  it('keeps everything else in the URL intact', () => {
    const url = new URL(withPoolSettings(base));
    expect(url.searchParams.get('schema')).toBe('public');
    expect(url.username).toBe('user');
    expect(url.pathname).toBe('/instilify');
  });

  it('leaves a malformed URL alone', () => {
    // The database should report a bad URL clearly, rather than this turning it
    // into a parse error at boot.
    expect(withPoolSettings('not-a-url')).toBe('not-a-url');
  });
});
