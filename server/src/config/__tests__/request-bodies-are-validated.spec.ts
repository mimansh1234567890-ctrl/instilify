import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * A request body is only validated if its type is a class.
 *
 * `ValidationPipe` decides whether to validate from `design:paramtype`, the
 * type TypeScript emits for the parameter. A class emits the class. An inline
 * shape — `@Body() body: { type: string }` — emits `Object`, and `toValidate`
 * refuses `Object` on purpose, because validating a bare object against no
 * schema is meaningless. So the pipe silently does nothing: no `whitelist`, no
 * `forbidNonWhitelisted`, no `@IsString()`, no length limit. It looks validated
 * in the controller and is not.
 *
 * This already bit this codebase once on a WebSocket handler, where an inline
 * `@MessageBody()` type meant the gateway accepted anything at all. The shape
 * is invisible at a glance — the difference between a validated route and an
 * unvalidated one is whether a type has a name — so it is asserted here rather
 * than left to review.
 */

const SRC = join(__dirname, '..', '..');

/** `file:param` → why this body does not go through a DTO. */
const UNVALIDATED: Record<string, string> = {
  'account/data-export.controller.ts:body':
    'the service refuses anything that is not an export type, and `filters` is free-form by design',
  'contracts/templates.controller.ts:body':
    'the values fill a template whose placeholders the template itself defines, so there is no fixed shape to declare',
  'operations/operations.controller.ts:body':
    'one setting value, whose type depends on the key; SystemConfigService validates it per key and the route is staff-only',
};

function controllers(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...controllers(full));
    else if (entry.endsWith('.controller.ts')) out.push(full);
  }
  return out;
}

/** Types that emit `Object` and therefore skip validation entirely. */
const UNVALIDATABLE = /^(any|unknown|object|Record<|\{)/;

type Binding = { key: string; type: string; file: string; line: number };

function wholeBodyBindings(): Binding[] {
  const found: Binding[] = [];

  for (const file of controllers(SRC)) {
    const rel = file.slice(file.lastIndexOf('/src/') + 5);
    const lines = readFileSync(file, 'utf8').split('\n');

    lines.forEach((line, i) => {
      // `@Body() name: Type` — a whole-body binding. `@Body('field')` picks one
      // property and is a string, which the pipe handles on its own.
      const single = /@Body\(\)\s*(\w+)\s*:\s*([A-Za-z_][\w.]*(?:<[^>]*>)?|\{[^}]*\})\s*[,)]/.exec(line);
      const multi = /@Body\(\)\s*(\w+)\s*:\s*(\{)\s*$/.exec(line);
      const m = single ?? multi;
      if (!m) return;

      found.push({ key: `${rel}:${m[1]}`, type: m[2].trim(), file: rel, line: i + 1 });
    });
  }

  return found;
}

describe('every request body goes through a class the pipe can validate', () => {
  const bindings = wholeBodyBindings();

  it('found the bindings at all, so a parse failure cannot pass this file', () => {
    expect(bindings.length).toBeGreaterThan(50);
    expect(bindings.filter((b) => /Dto$/.test(b.type)).length).toBeGreaterThan(30);
  });

  it('leaves no body typed as a shape the pipe will skip', () => {
    const skipped = bindings
      .filter((b) => UNVALIDATABLE.test(b.type))
      .filter((b) => !(b.key in UNVALIDATED))
      .map((b) => `${b.file}:${b.line} ${b.type}`);

    // If this fails: give the parameter a class with `class-validator`
    // decorators, the way every other controller here does. An inline type
    // compiles to `Object` and is not validated at all.
    expect(skipped.sort()).toEqual([]);
  });

  it('keeps the exceptions honest, so one cannot outlive the code it describes', () => {
    const present = new Set(
      bindings.filter((b) => UNVALIDATABLE.test(b.type)).map((b) => b.key),
    );
    const stale = Object.keys(UNVALIDATED).filter((key) => !present.has(key));
    expect(stale.sort()).toEqual([]);
  });

  /**
   * The pipe itself, pinned.
   *
   * The exceptions above are only safe while the pipe is strict for everything
   * else. `whitelist` strips unknown properties and `forbidNonWhitelisted`
   * refuses them outright; dropping either would make every DTO in the
   * application a suggestion.
   */
  it('registers the pipe strictly, which is what makes a DTO mean anything', () => {
    // Registered in app-setup.ts, which both main.ts and the e2e harness call
    // — so the tests speak to an application configured exactly like the one
    // that serves traffic.
    const setup = readFileSync(join(SRC, 'app-setup.ts'), 'utf8');
    expect(setup).toMatch(/whitelist:\s*true/);
    expect(setup).toMatch(/forbidNonWhitelisted:\s*true/);
  });
});
