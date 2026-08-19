/**
 * Run before `prisma migrate deploy` in a production pipeline.
 *
 * Exits non-zero on any error finding, so the migration — the irreversible
 * step — never runs against a misconfigured environment.
 */
import { preflight } from '../src/config/deploy-preflight';

const findings = preflight(process.env);
const errors = findings.filter((f) => f.level === 'error');

for (const f of findings) {
  console.log(`${f.level === 'error' ? '✖' : '⚠'} ${f.message}`);
}

if (errors.length === 0) {
  console.log('✔ preflight passed — safe to run migrations');
  process.exit(0);
}

console.log(`${errors.length} error(s). Refusing to migrate.`);
process.exit(1);
