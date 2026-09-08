/// <reference types="node" />
// Node types file-locally — see app/__tests__/inkOnPaper.test.ts for why the
// app itself must not have `fs`.

import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The app's status tables must cover every state the server can send.
 *
 * `app/contracts.tsx` listed five of `ContractStatus`'s seven. `fromServer`
 * casts `c.status` straight out of an `any`, so a TERMINATED or DISPUTED
 * contract arrived, missed the lookup table, and the screen read `.label` off
 * `undefined`. That is a crash on a list screen — and the two missing states
 * are precisely the ones a party most needs to see.
 *
 * Nothing catches this at compile time: the cast launders the server's shape,
 * and the table is a `Record<string, …>` that accepts any key. It fails the
 * first time a real contract is terminated, in production, for the party it
 * matters most to.
 *
 * So the enum is read from the schema — the one authoritative source — and
 * compared against what the screen knows.
 */

const schema = readFileSync(
  join(__dirname, '..', '..', 'server', 'prisma', 'schema.prisma'),
  'utf8',
);

/** Pull an enum's members out of the Prisma schema. */
function prismaEnum(name: string): string[] {
  const m = schema.match(new RegExp(`enum ${name}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`enum ${name} not found in schema.prisma`);
  return m[1]
    .split('\n')
    .map((l) => l.replace(/\/\/.*/, '').trim())
    .filter((l) => /^[A-Z_]+$/.test(l));
}

/** The keys of a `const <name> = { … }` object literal in a screen. */
function objectKeys(file: string, name: string): string[] {
  const src = readFileSync(join(__dirname, '..', file), 'utf8');
  const at = src.indexOf(`const ${name}`);
  if (at < 0) throw new Error(`${name} not found in ${file}`);
  const open = src.indexOf('{', src.indexOf('=', at));
  let depth = 0;
  let end = open;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  return [...src.slice(open, end).matchAll(/^\s{2}([A-Z_]+):/gm)].map((m) => m[1]);
}

describe('screens know every state the server can send', () => {
  /*
    Every screen that keys a lookup table off a server enum. Running this scan
    the first time found three more beyond the contracts crash that prompted it:

      escrow.tsx / campaign-detail.tsx  missing CANCELLED, and BOTH fell back
        to FUNDED — so an escrow ended by agreement rendered as "In Escrow"
        behind a closed padlock. The screen told a brand its money was still
        held on a deal that had been cancelled. A wrong answer about money is
        worse than a crash, because nobody reports it.

      invoices.tsx  missing VIEWED and DISPUTED, with no fallback at all, so
        `config.label` read off undefined and the list crashed. VIEWED is not
        an edge case — the server sets it the moment a recipient opens the
        invoice, the ordinary next thing after SENT.

    The paper tables are checked too: a state the ink table knows and the paper
    one does not is the same bug wearing the new design.
  */
  it.each([
    ['contracts.tsx', 'statusConfig', 'ContractStatus'],
    ['escrow.tsx', 'statusConfig', 'EscrowStatus'],
    ['escrow.tsx', 'paperStatus', 'EscrowStatus'],
    ['campaign-detail.tsx', 'escrowStatusConfig', 'EscrowStatus'],
    ['invoices.tsx', 'statusConfig', 'InvoiceStatus'],
    ['milestones.tsx', 'statusConfig', 'MilestoneStatus'],
    ['milestones.tsx', 'paperStatus', 'MilestoneStatus'],
    ['disputes.tsx', 'statusConfig', 'DisputeStatus'],
  ])('%s / %s covers %s', (file, table, enumName) => {
    const known = objectKeys(file as string, table as string);
    const missing = prismaEnum(enumName as string).filter((v) => !known.includes(v));
    expect(missing).toEqual([]);
  });
});
