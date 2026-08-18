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
  testTimeout: 30_000,
  setupFiles: ['<rootDir>/test/setup-env.ts'],
};
