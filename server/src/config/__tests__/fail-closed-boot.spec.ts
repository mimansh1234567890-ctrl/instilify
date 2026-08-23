import { execFileSync, spawnSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

const SERVER = join(__dirname, '..', '..', '..');
const ENTRY = join(SERVER, 'dist', 'main.js');

/**
 * A production boot with nothing configured must exit non-zero.
 *
 * ── Why this spawns a process instead of calling a function ────────────
 *
 * The validator was already correct and unit-tested: it printed all seventeen
 * missing variables and "Refusing to start". The defect was one level out —
 * `main.ts` called `bootstrap()` with no rejection handler, so Nest logged the
 * error and the process stayed up. Against the built container it ran for over
 * two minutes and had to be killed.
 *
 * Nothing short of running the real entrypoint can catch that. A unit test on
 * the validator passes either way, and a source-level assertion that `.catch`
 * exists would pass on a `.catch` that forgot to exit.
 *
 * The distinction matters in production: a container in `running` does not
 * abort a rollout. It waits for three liveness failures and then sits there.
 */
describe('failing closed', () => {
  // Built rather than assumed: this asserts on dist/, so a stale or absent
  // build would otherwise make the test meaningless rather than failing.
  beforeAll(() => {
    if (!existsSync(ENTRY)) {
      execFileSync('npm', ['run', 'build'], { cwd: SERVER, stdio: 'inherit' });
    }
  }, 300_000);

  it('exits non-zero when production configuration is missing', () => {
    const result = spawnSync(process.execPath, [ENTRY], {
      cwd: SERVER,
      // Deliberately bare. PATH is kept so node itself can run; nothing the
      // server needs is present.
      env: { NODE_ENV: 'production', PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
      timeout: 60_000,
    });

    // `null` means the timeout killed it — which is the bug, not a slow test.
    expect(result.signal).toBeNull();
    expect(result.status).not.toBe(0);
    expect(result.status).toBeGreaterThan(0);
  }, 90_000);

  it('says what is missing before it goes', () => {
    const result = spawnSync(process.execPath, [ENTRY], {
      cwd: SERVER,
      env: { NODE_ENV: 'production', PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
      timeout: 60_000,
    });

    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

    // An exit with no explanation is not much better than a hang: whoever is
    // watching the deploy has to be told which variables to set.
    expect(output).toMatch(/Invalid environment for NODE_ENV=production/);
    expect(output).toMatch(/Refusing to start/);

    /**
     * Counted, not named.
     *
     * A developer machine has server/.env, which dotenv loads whatever NODE_ENV
     * says, so the exact set of complaints differs between here and a container
     * — where nothing is set and all seventeen appear. Asserting on specific
     * names would pass or fail on which developer ran it.
     */
    const named = output.match(/^\s+- [A-Z][A-Z0-9_]+ /gm) ?? [];
    expect(named.length).toBeGreaterThanOrEqual(5);
  }, 90_000);
});
