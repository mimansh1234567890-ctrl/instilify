/**
 * Environment for the unit suite, set before any module is imported.
 *
 * `BCRYPT_COST` is read at import time, so it has to be in place before
 * `auth.service` is loaded — which is what `setupFiles` is for, as opposed to
 * `setupFilesAfterEnv`.
 *
 * Hashing is not what these tests are about, and at cost 12 it is most of what
 * they spend: `changePassword` alone verifies one hash and writes another, and
 * it began failing jest's five-second default on a busy machine. The end-to-end
 * suite was given the same treatment for the same reason. `BCRYPT_COST` refuses
 * anything under 12 outside a test environment, so this cannot escape.
 */
process.env.NODE_ENV = 'test';
process.env.BCRYPT_COST = process.env.BCRYPT_COST ?? '4';
