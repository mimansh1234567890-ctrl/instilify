/**
 * Only for jest, and only to reach a few ESM-only dependencies.
 *
 * `@scure/base` (pulled in by otplib's base32 plugin) publishes ESM with no
 * CommonJS build. Node 22 can `require()` that, which is why the application
 * itself is unaffected, but jest's module registry cannot — so those packages
 * are transformed on the way in. Nothing about the shipped build changes.
 */
module.exports = {
  presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
};
