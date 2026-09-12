/**
 * End-to-end tests: the real Nest app, a real Postgres, a real Redis.
 *
 * Separate from the unit config because these are slower, run serially (they
 * share one database), and boot the whole application rather than a service
 * with its dependencies stubbed. This is the layer the unit tests cannot
 * reach — the one where a route that was deleted from a controller shows up as
 * a 404, not as 250 green specs.
 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // `@scure/base`, reached through otplib's base32 plugin, publishes ESM with
  // no CommonJS build. Node 22 can require() that, which is why the app is
  // unaffected, but jest's module registry cannot -- so it is transformed on
  // the way in. Matches the unit config; nothing about the shipped build
  // changes.
  transformIgnorePatterns: ['node_modules/(?!(@scure|@noble|otplib|@otplib)/)'],
  rootDir: '.',
  roots: ['<rootDir>/test'],
  testRegex: '.*\\.e2e-spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: { '^.+\\.ts$': 'ts-jest', '^.+\\.js$': 'babel-jest' },
  // One database, shared: the suites must not race each other.
  maxWorkers: 1,
  /**
   * Generous, because the budget is not what these tests are about.
   *
   * Five full runs failed on this and not one failure was an assertion: the
   * suites that lost the race were different every time — session management
   * once, deal loop the next, affiliate and payout the next — and every one of
   * them passed when run on its own.
   *
   * Two real causes came out of chasing it rather than raising this first, and
   * both are fixed: `BCRYPT_COST` was hard-coded at 12 while this suite
   * registers and signs in several hundred times, and the scheduler fixture
   * asked for a task due "one second ago" across two clocks that drift by more
   * than that in Docker. Neither was enough. What is left is that each of these
   * boots a Nest application, talks to a real Postgres and drives real HTTP,
   * and thirty seconds of that is tight on a developer machine with other work
   * on it — and CI is usually slower, not faster.
   *
   * A suite that fails on a busy laptop is one people learn to ignore, which
   * costs more than it saves. A genuine hang still fails here; it just fails
   * two minutes later, and two minutes of a run this long is not the cost that
   * matters.
   */
  testTimeout: 120_000,
  setupFiles: ['<rootDir>/test/setup-env.ts'],
};
