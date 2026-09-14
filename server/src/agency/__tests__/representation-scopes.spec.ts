import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

import { RepresentationScope } from '@prisma/client';

/**
 * Delegation is storage, not yet a mechanism — and this keeps that true until
 * somebody decides otherwise on purpose.
 *
 * ── What the audit found ───────────────────────────────────────────────
 *
 * `Representation` carries a principal, an agent, a scope array, a status, a
 * validity window and `approvedByPrincipalAt`. The code reads it in two places
 * — a dashboard count and the roster list — and writes it in none. No route
 * creates, approves or revokes one. And not one of the four scope values is
 * read by any code anywhere.
 *
 * So an agent cannot negotiate, accept, submit or view earnings for anybody:
 * **not because a check refuses them, but because no route offers it.** That is
 * a perfectly safe position and a completely different one from "enforced".
 *
 * ── Why a test and not a paragraph ─────────────────────────────────────
 *
 * "Safe because the feature does not exist" stops being true the moment the
 * feature exists, and whoever builds acting-as will not have read
 * `docs/AGENCY_TEAM_SECURITY.md` first. A document nobody re-reads becomes a
 * failing test somebody has to answer — the same idiom as `serverReach` and
 * `screenReach` elsewhere in this repository.
 *
 * **If this test fails, that is not a bug to route around.** It means
 * delegation is being wired up, and §8 of that document lists the five product
 * questions that have to be answered first — which scope gates which route,
 * whether an action is attributed to the agent or the principal, what
 * `VIEW_EARNINGS` may expose, and what happens to in-flight work on revocation.
 */

const SRC = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      // The test tree is allowed to name the scopes — this file does.
      if (entry === '__tests__') continue;
      out.push(...sourceFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('representation scopes are stored and not yet enforced', () => {
  it('still has exactly the four scopes the audit traced', () => {
    // A fifth would mean the model grew without this guard being revisited.
    expect(Object.keys(RepresentationScope).sort()).toEqual([
      'ACCEPT_OFFERS',
      'NEGOTIATE',
      'SUBMIT_WORK',
      'VIEW_EARNINGS',
    ]);
  });

  it('is read by no source file, so no route can be gated on one yet', () => {
    const readers: string[] = [];

    for (const file of sourceFiles(SRC)) {
      const src = readFileSync(file, 'utf8');
      for (const scope of Object.keys(RepresentationScope)) {
        // Word-boundary match: `NEGOTIATE` as an identifier, not inside prose.
        if (new RegExp(`\\b${scope}\\b`).test(src)) {
          readers.push(`${file.replace(SRC, 'src')} → ${scope}`);
        }
      }
    }

    expect(readers).toEqual([]);
  });

  it('exposes no route that could create or approve a delegation', () => {
    /**
     * The other half of the posture. Scopes being unread would not matter if a
     * route already wrote `approvedByPrincipalAt` — delegation would then exist
     * and simply be ungated, which is worse than not existing.
     */
    const controller = readFileSync(join(SRC, 'agency', 'agency.controller.ts'), 'utf8');
    const mutating = [...controller.matchAll(/@(Post|Put|Patch|Delete)\(/g)].map((m) => m[1]);

    expect(mutating).toEqual([]);
  });
});
