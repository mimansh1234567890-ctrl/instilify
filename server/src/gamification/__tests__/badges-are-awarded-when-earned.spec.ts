const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');

/**
 * A badge nobody grants is not a reward.
 *
 * `checkAndAward` is the only thing that writes a `UserBadge`, and its own
 * comment said it was "called after milestone completion, review submission,
 * etc." — describing wiring that had never existed. Its callers were a referral
 * converting and the user tapping a button, so a creator whose tenth campaign
 * had just been approved saw 100% on the achievements screen and no badge:
 * `getBadgeProgress` measures live, and only `checkAndAward` writes.
 *
 * It was not wired because of the import graph, not because anybody decided
 * against it. `GamificationModule` imported the whole of `ReviewsModule` to
 * reach `ReputationService`, which made reviews a dependency of gamification
 * and put a cycle exactly where the call needed to go. `ReputationService`
 * depends on nothing but Prisma, so it moved into its own module and the cycle
 * went with it.
 *
 * These read the source because the thing being pinned is the shape of the
 * dependency graph. A runtime test would catch the missing call but not the
 * reason it was missing, and the cycle is what will quietly come back.
 */

const read = (p: string) => fs.readFileSync(p, 'utf8');

/**
 * The file with its comments removed.
 *
 * These assertions are about what a module imports, and the comments here
 * explain the change by naming the dependency that was dropped — so matching
 * raw text would read an explanation as the thing it describes.
 */
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

const gamificationModule = code('src/gamification/gamification.module.ts');
const reviewsModule = code('src/reviews/reviews.module.ts');
const receiptsModule = code('src/receipts/receipts.module.ts');
const milestonesModule = code('src/milestones/milestones.module.ts');
const reviewsService = read('src/reviews/reviews.service.ts');
const milestonesService = read('src/milestones/milestones.service.ts');

describe('the dependency that made this impossible', () => {
  it('IS GONE — gamification no longer depends on reviews', () => {
    expect(gamificationModule).not.toContain('ReviewsModule');
    expect(gamificationModule).toContain('ReputationModule');
  });

  it('is gone for receipts too, which only ever wanted reputation', () => {
    expect(receiptsModule).not.toContain('ReviewsModule');
    expect(receiptsModule).toContain('ReputationModule');
  });

  it('is not papered over with forwardRef', () => {
    // A cycle that Nest can resolve is still a cycle, and the next person to
    // add an import here would be told it works.
    for (const source of [gamificationModule, reviewsModule, milestonesModule]) {
      expect(source).not.toContain('forwardRef');
    }
  });

  it('lets reviews import gamification, which is the point of the move', () => {
    expect(reviewsModule).toContain('GamificationModule');
  });
});

describe('the callers the comment claimed', () => {
  it('NOW EXIST — a review awards what it earned', () => {
    expect(reviewsService).toContain('this.gamification.checkAndAward(');
  });

  it('and approved work does too, which is what most of the catalogue counts', () => {
    expect(milestonesService).toContain('this.gamification.checkAndAward(');
    expect(milestonesModule).toContain('GamificationModule');
  });

  it('are best-effort, so a badge never fails the thing that earned it', () => {
    // Both sit inside their own try, after the work is committed. A review that
    // failed because a badge could not be granted would be the worse bug.
    for (const source of [reviewsService, milestonesService]) {
      const call = source.indexOf('this.gamification.checkAndAward(');
      const before = source.slice(Math.max(0, call - 400), call);
      expect(before).toMatch(/try\s*\{[^}]*$/);
    }
  });
});

export {};
