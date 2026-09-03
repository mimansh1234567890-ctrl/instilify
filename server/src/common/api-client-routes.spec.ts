import * as fs from 'fs';
import * as path from 'path';

/**
 * Every path the mobile client calls must be a route the server declares.
 *
 * Five did not, and nothing caught them: `/referrals/list` (the controller
 * lists on `@Get()`), `POST /referrals/apply` with the code in the body (it
 * is a path segment), `/tax/info` for both GET and PUT (the controller is
 * `/tax`), `/tax/documents`, and two `/account/subscription` routes that
 * exist nowhere at all - behind a screen that sold Rs 1,999/month.
 *
 * Typecheck cannot see this: both sides compile perfectly while pointing at
 * different URLs. Only a request finds out, and by then it is a user.
 */
describe('client routes exist on the server', () => {
  const repo = path.resolve(__dirname, '..', '..', '..');
  const serverSrc = path.join(repo, 'server', 'src');

  /** `${qs.toString()}` contains a `}`, so a flat [^}]* regex mis-parses it. */
  const stripInterpolation = (p: string) => {
    let out = '';
    for (let i = 0; i < p.length; ) {
      if (p.startsWith('${', i)) {
        let depth = 1;
        let j = i + 2;
        while (j < p.length && depth > 0) {
          if (p[j] === '{') depth++;
          else if (p[j] === '}') depth--;
          j++;
        }
        out += ' ';
        i = j;
      } else {
        out += p[i];
        i++;
      }
    }
    return out;
  };

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      return e.isDirectory() ? walk(full) : full.endsWith('.controller.ts') ? [full] : [];
    });

  const routes: { verb: string; segments: string[] }[] = [];
  for (const file of walk(serverSrc)) {
    const src = fs.readFileSync(file, 'utf8');
    /**
     * Every `@Controller` in the file, with where it sits.
     *
     * This took the first one only, and three files declare two classes —
     * receipts, checkout and safety. Every route in the second class was
     * given the first class's prefix, so `POST /ops/reports/:id/decide` was
     * recorded as `POST /safety/:id/decide` and the real route was never in
     * the set at all. The client call that matched it then looked like a call
     * to a route that does not exist.
     *
     * Also matches a bare `@Controller()`, which is a prefix of nothing rather
     * than a file to skip: ten controllers here put the whole path on each
     * route.
     */
    const controllers = [...src.matchAll(/@Controller\(\s*(?:'([^']*)')?\s*\)/g)].map((c) => ({
      at: c.index ?? 0,
      prefix: c[1] ?? '',
    }));
    if (controllers.length === 0) continue;

    const decorator = /@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = decorator.exec(src)) !== null) {
      // The class a route belongs to is the last one declared above it.
      const owner = controllers.filter((c) => c.at < m!.index).pop();
      if (!owner) continue;
      const full = [owner.prefix, m[2] ?? ''].filter(Boolean).join('/');
      routes.push({ verb: m[1].toUpperCase(), segments: full.split('/').filter(Boolean) });
    }
  }

  const api = fs.readFileSync(path.join(repo, 'lib', 'api.ts'), 'utf8');
  const calls: { verb: string; path: string; line: number }[] = [];
  const request = /this\.request\(\s*(`[^`]*`|'[^']*')(?:\s*,\s*\{([^}]*))?/g;
  let c: RegExpExecArray | null;
  while ((c = request.exec(api)) !== null) {
    const raw = stripInterpolation(c[1].replace(/^[`']|[`']$/g, ''));
    calls.push({
      verb: (/method:\s*'(\w+)'/.exec(c[2] ?? '')?.[1] ?? 'GET').toUpperCase(),
      path: raw,
      line: api.slice(0, c.index).split('\n').length,
    });
  }

  /**
   * An interpolated segment matches a `:param` or a literal: the client's
   * `/cancellations/${id}/${decision}` is typed to 'accept' | 'reject' |
   * 'withdraw', which are three real literal routes.
   */
  const matches = (call: string[], route: string[]) =>
    call.length === route.length &&
    call.every((seg, i) => seg === ' ' || route[i].startsWith(':') || route[i] === seg);

  it('found both sides to compare', () => {
    expect(routes.length).toBeGreaterThan(200);
    expect(calls.length).toBeGreaterThan(150);
  });

  it('has no client call without a matching server route', () => {
    const unmatched = calls.filter((call) => {
      const withoutQuery = call.path.split('?')[0];
      const candidates = new Set([withoutQuery, withoutQuery.replace(/ $/, '')]);
      return ![...candidates].some((cand) => {
        const segs = cand.split('/').filter(Boolean);
        return routes.some((r) => r.verb === call.verb && matches(segs, r.segments));
      });
    });

    expect(
      unmatched.map((u) => `lib/api.ts:${u.line} ${u.verb} ${u.path.replace(/ /g, '<param>')}`),
    ).toEqual([]);
  });
});
