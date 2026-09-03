import {
  board,
  closedOnes,
  COLUMNS,
  CLOSED,
  isReversal,
  MOVE_LABEL,
  movesFrom,
  whyStuck,
  type Stage,
} from '../pipeline';

/**
 * The board must not offer a move that tells a creator the opposite of what
 * they were already told, and must not let a brand mark something "viewed"
 * without looking at it.
 */

const ALL: Stage[] = [
  'PENDING', 'VIEWED', 'SHORTLISTED', 'NEGOTIATING',
  'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'COMPLETED',
];

describe('movesFrom', () => {
  it('lets a brand shortlist or pass on a new application', () => {
    expect(movesFrom('PENDING')).toEqual(['SHORTLISTED', 'REJECTED']);
  });

  it('lets a shortlisted creator be hired', () => {
    expect(movesFrom('SHORTLISTED')).toContain('ACCEPTED');
  });

  it('never offers VIEWED as a move', () => {
    // The backend writes it when the brand actually opens the application. A
    // creator reads "viewed" as meaning exactly that, and a button here would
    // let a brand mark it without looking.
    for (const stage of ALL) {
      expect(movesFrom(stage)).not.toContain('VIEWED');
    }
  });

  it('never offers NEGOTIATING as a move', () => {
    // An application gets there because an offer was made. A card sitting in
    // Negotiating with no offer behind it is the board lying about the deal.
    for (const stage of ALL) {
      expect(movesFrom(stage)).not.toContain('NEGOTIATING');
    }
  });

  it('offers nothing from a stage that has ended', () => {
    for (const stage of ['REJECTED', 'WITHDRAWN', 'COMPLETED'] as Stage[]) {
      expect(movesFrom(stage)).toEqual([]);
    }
  });

  it('never offers a move back out of a closed stage', () => {
    // Undoing a rejection is not a board action: the creator has already been
    // told where they stand.
    for (const from of CLOSED) {
      for (const to of movesFrom(from)) {
        expect(isReversal(from, to)).toBe(false);
      }
    }
  });

  it('does not offer COMPLETED, which follows the work', () => {
    for (const stage of ALL) {
      expect(movesFrom(stage)).not.toContain('COMPLETED');
    }
  });

  it('has a label for every move it offers', () => {
    // A button with no words is the icon-only control problem again.
    for (const stage of ALL) {
      for (const move of movesFrom(stage)) {
        expect(MOVE_LABEL[move]).toBeTruthy();
      }
    }
  });
});

describe('whyStuck', () => {
  it('explains every stage that offers no moves', () => {
    // A card with no buttons and no explanation reads as broken.
    for (const stage of ALL) {
      if (movesFrom(stage).length === 0) {
        expect(whyStuck(stage)).toBeTruthy();
      }
    }
  });

  it('says nothing where there are moves to make', () => {
    expect(whyStuck('PENDING')).toBeNull();
    expect(whyStuck('SHORTLISTED')).toBeNull();
  });

  it('points at the negotiation rather than the board', () => {
    expect(whyStuck('NEGOTIATING')).toContain('negotiation');
  });
});

describe('isReversal', () => {
  it('is true when leaving a closed stage', () => {
    expect(isReversal('REJECTED', 'SHORTLISTED')).toBe(true);
    expect(isReversal('WITHDRAWN', 'ACCEPTED')).toBe(true);
  });

  it('is false for ordinary forward movement', () => {
    expect(isReversal('PENDING', 'SHORTLISTED')).toBe(false);
    expect(isReversal('SHORTLISTED', 'REJECTED')).toBe(false);
  });

  it('is false between two closed stages', () => {
    expect(isReversal('REJECTED', 'WITHDRAWN')).toBe(false);
  });
});

describe('board', () => {
  const app = (id: string, status: Stage) => ({ id, status });

  it('groups applications into the columns, in order', () => {
    const cols = board([
      app('a', 'ACCEPTED'),
      app('b', 'PENDING'),
      app('c', 'PENDING'),
    ]);
    expect(cols.map((c) => c.stage)).toEqual(COLUMNS.map((c) => c.stage));
    expect(cols.find((c) => c.stage === 'PENDING')?.items.map((i) => i.id)).toEqual(['b', 'c']);
    expect(cols.find((c) => c.stage === 'ACCEPTED')?.items).toHaveLength(1);
  });

  it('leaves closed applications out of the columns', () => {
    // A board of dead ends is mostly dead ends.
    const cols = board([app('r', 'REJECTED'), app('w', 'WITHDRAWN')]);
    expect(cols.every((c) => c.items.length === 0)).toBe(true);
  });

  it('returns every column even when nothing is in it', () => {
    // An empty column is information: it says nobody is at that stage.
    expect(board([])).toHaveLength(COLUMNS.length);
  });
});

describe('closedOnes', () => {
  it('collects what ended, for below the board', () => {
    const rows = [
      { id: 'a', status: 'PENDING' as Stage },
      { id: 'r', status: 'REJECTED' as Stage },
      { id: 'w', status: 'WITHDRAWN' as Stage },
    ];
    expect(closedOnes(rows).map((r) => r.id)).toEqual(['r', 'w']);
  });
});
