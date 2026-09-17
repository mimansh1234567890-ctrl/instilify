import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { LedgerAccountType, LedgerDirection, type Prisma } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { MetricsService } from '../observability/metrics.service';

/**
 * Double-entry ledger.
 *
 * Two rules, and everything else follows from them:
 *
 *   1. Every posting balances. Debits equal credits, always.
 *   2. Entries are immutable. A mistake is corrected by a new posting, never
 *      by editing or deleting an old one.
 *
 * Balances are therefore derived by summing entries, not read from a column
 * that something might have forgotten to update. That is what makes the money
 * reconcilable: you can always ask "why is this balance what it is" and get a
 * list of events that add up to it.
 *
 * Amounts are integers in the currency's minor unit — paise, cents. Money in a
 * Float is a real defect: 0.1 + 0.2 !== 0.3, and across a ledger that error
 * compounds silently until the books do not balance.
 */

export type PostingLeg = {
  accountId: string;
  direction: LedgerDirection;
  /** Positive minor units; `direction` carries the sign. */
  amount: bigint;
};

/**
 * A Prisma client, which may be a transaction.
 *
 * Callers that must commit a posting together with the rows it explains pass
 * their `tx` in. Without this, a claim on an escrow row and the ledger entry
 * that justifies it were two separate commits, and a crash between them left
 * money claimed but never moved.
 */
export type Db = PrismaService | Prisma.TransactionClient;

export type AccountRef = {
  type: LedgerAccountType;
  /** Omitted for platform accounts, which belong to nobody. */
  userId?: string | null;
  currency?: string;
};

@Injectable()
export class LedgerService {
  constructor(
    private prisma: PrismaService,
    private metrics: MetricsService,
  ) {}

  /**
   * Counted by outcome, because the interesting failures here are invisible in
   * HTTP status codes — a refused payout is a well-handled 400, and a rise in
   * `insufficient` or `unbalanced` is the thing worth alerting on.
   *
   * `refType` is a small fixed set (campaign, payout, refund, withdrawal), so
   * it is safe as a label; an id never would be.
   */
  private count(refType: string | undefined, outcome: string) {
    this.metrics.ledgerPostings.inc({ kind: refType ?? 'other', outcome });
  }

  /** Finds or creates the account for a (type, user, currency) triple. */
  async accountFor(ref: AccountRef, db: Db = this.prisma): Promise<string> {
    const currency = ref.currency ?? 'INR';
    const userId = ref.userId ?? null;

    /*
     * An account belongs to a user or to the platform, never to neither.
     *
     * `ref.userId ?? null` accepted `undefined` silently, so any caller with a
     * mistyped or unset variable created a USER_AVAILABLE row owned by nobody.
     * Nothing would ever find it again — every balance lookup is keyed on the
     * user — so money posted there would be money in an account that answers to
     * no one, while the ledger still reconciled to zero globally.
     *
     * The dev database holds one: a USER_AVAILABLE with a null userId created
     * after the migration that swept the previous ones away. It carries no
     * entries, which is the only reason this is a near miss rather than a loss.
     *
     * Failing here is the point. The reverse is worth guarding too: a platform
     * account carrying a userId would be one user's share of platform revenue.
     */
    const userScoped = ref.type === LedgerAccountType.USER_AVAILABLE
      || ref.type === LedgerAccountType.USER_PENDING;
    if (userScoped && !userId) {
      throw new Error(`${ref.type} needs a userId — an account owned by nobody can never be read back`);
    }
    if (!userScoped && userId) {
      throw new Error(`${ref.type} is a platform account and must not carry a userId`);
    }

    const existing = await db.ledgerAccount.findFirst({
      where: { type: ref.type, userId, currency },
      select: { id: true },
    });
    if (existing) return existing.id;

    try {
      const created = await db.ledgerAccount.create({
        data: { type: ref.type, userId, currency },
        select: { id: true },
      });
      return created.id;
    } catch (err) {
      /**
       * Two callers created the same account at once.
       *
       * Postgres allows multiple NULLs in a UNIQUE index, so for platform
       * accounts — which have `userId: null` — the constraint does not stop a
       * duplicate at all. Two concurrent funding webhooks could therefore each
       * create a `PLATFORM_CASH` row, and money credited to one would be
       * invisible to a payout checking the balance of the other: the ledger
       * still reconciles globally while a withdrawal is refused for
       * insufficient funds. A partial unique index closes it properly
       * (migration `platform_ledger_account_unique`); re-reading here closes
       * the window for user-scoped accounts too.
       */
      const raced = await db.ledgerAccount.findFirst({
        where: { type: ref.type, userId, currency },
        select: { id: true },
      });
      if (raced) return raced.id;
      throw err;
    }
  }

  /**
   * Writes one balanced posting, atomically.
   *
   * `idempotencyKey` is what makes a replayed provider webhook safe: the
   * second attempt returns the original posting rather than moving the money
   * twice.
   */
  async post(
    params: {
      idempotencyKey: string;
      description?: string;
      refType?: string;
      refId?: string;
      legs: PostingLeg[];
      currency?: string;
    },
    db: Db = this.prisma,
  ) {
    const { idempotencyKey, legs } = params;
    const currency = params.currency ?? 'INR';

    if (legs.length < 2) {
      throw new BadRequestException('A posting needs at least two legs');
    }

    let debits = 0n;
    let credits = 0n;
    for (const leg of legs) {
      if (leg.amount <= 0n) {
        throw new BadRequestException('Leg amounts must be positive; direction carries the sign');
      }
      if (leg.direction === LedgerDirection.DEBIT) debits += leg.amount;
      else credits += leg.amount;
    }
    if (debits !== credits) {
      // Refusing here is the whole point: an unbalanced posting is a bug that
      // would otherwise become a silent discrepancy nobody can trace later.
      this.count(params.refType, 'unbalanced');
      throw new BadRequestException(
        `Posting does not balance: debits ${debits} vs credits ${credits}`,
      );
    }

    const already = await db.ledgerPosting.findUnique({
      where: { idempotencyKey },
      include: { entries: true },
    });
    if (already) {
      this.count(params.refType, 'duplicate');
      return already;
    }

    try {
      const posting = await db.ledgerPosting.create({
        data: {
          idempotencyKey,
          description: params.description ?? '',
          refType: params.refType,
          refId: params.refId,
          entries: {
            create: legs.map((leg) => ({
              accountId: leg.accountId,
              direction: leg.direction,
              amount: leg.amount,
              currency,
            })),
          },
        },
        include: { entries: true },
      });
      this.count(params.refType, 'posted');
      return posting;
    } catch (err) {
      /**
       * Two deliveries of the same event, at the same moment.
       *
       * The check above is a read, so both see nothing and both insert. The
       * unique index is what actually stops the second posting — it always
       * did, and the money was never at risk. What it did *not* do was fail
       * gracefully: the loser threw P2002 out of the webhook handler as a 500,
       * the provider read that as "not delivered" and retried, and an
       * operator reading the logs saw a database error on the funding path
       * with no way to tell it apart from a real one.
       *
       * The constraint stays the protection. This just gives the loser the
       * same answer the second-arriving delivery would have got a moment
       * later.
       */
      if (
        typeof err === 'object' &&
        err !== null &&
        (err as { code?: string }).code === 'P2002'
      ) {
        /**
         * The read back only works outside a transaction.
         *
         * Postgres aborts the entire transaction on a constraint violation, so
         * a query issued after one inside `tx` fails with 25P02, "current
         * transaction is aborted". The recovery below then threw a
         * `PrismaClientUnknownRequestError` naming a line in this file — a 500,
         * which is the exact outcome the recovery was written to prevent, and
         * it had never worked for eleven of the fourteen call sites, because
         * eleven of them pass a transaction.
         *
         * Inside one there is nothing to recover: rolling the whole operation
         * back is right, because a duplicate must not half-commit. What was
         * wrong was the shape of the failure. A `ConflictException` says the
         * true thing — somebody else posted this exact key — and a racing
         * caller can tell it apart from a server fault without reading a stack
         * trace.
         */
        this.count(params.refType, 'duplicate');

        if (db !== this.prisma) {
          throw new ConflictException(
            'That entry has already been posted; another request got there first',
          );
        }

        const winner = await db.ledgerPosting.findUnique({
          where: { idempotencyKey },
          include: { entries: true },
        });
        if (winner) return winner;
      }
      throw err;
    }
  }

  /**
   * Posts only if the debited account can cover it, atomically.
   *
   * A read-then-write balance check is a double-spend: two concurrent payouts
   * both read the same balance, both pass, and both post. The row lock makes
   * the second request wait for the first to commit, so it sees the reduced
   * balance and is refused.
   */
  async postIfSufficient(params: {
    accountId: string;
    required: bigint;
    idempotencyKey: string;
    description?: string;
    refType?: string;
    refId?: string;
    legs: PostingLeg[];
    currency?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      // Lock the account row for the duration of the transaction. Any other
      // posting against it queues behind this one.
      await tx.$queryRaw`SELECT id FROM "LedgerAccount" WHERE id = ${params.accountId} FOR UPDATE`;

      const rows = await tx.ledgerEntry.groupBy({
        by: ['direction'],
        where: { accountId: params.accountId },
        _sum: { amount: true },
      });
      let balance = 0n;
      for (const row of rows) {
        const sum = row._sum.amount ?? 0n;
        balance += row.direction === LedgerDirection.CREDIT ? sum : -sum;
      }

      if (balance < params.required) {
        this.count(params.refType, 'insufficient');
        throw new BadRequestException('Insufficient balance');
      }

      const already = await tx.ledgerPosting.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
        include: { entries: true },
      });
      if (already) {
        this.count(params.refType, 'duplicate');
        return already;
      }

      this.count(params.refType, 'posted');
      return tx.ledgerPosting.create({
        data: {
          idempotencyKey: params.idempotencyKey,
          description: params.description ?? '',
          refType: params.refType,
          refId: params.refId,
          entries: {
            create: params.legs.map((leg) => ({
              accountId: leg.accountId,
              direction: leg.direction,
              amount: leg.amount,
              currency: params.currency ?? 'INR',
            })),
          },
        },
        include: { entries: true },
      });
    });
  }

  /**
   * Balance of an account, in minor units.
   *
   * Credits increase it, debits decrease it. Summed from entries every time —
   * there is no cached number that can drift.
   */
  /**
   * What is still held against one escrow, from the ledger.
   *
   * Two things are easy to get wrong here and both were got wrong in one of the
   * two copies of this that existed.
   *
   * **Refunds post under their own reference.** A refund debits `ESCROW_HELD`
   * with `refType: 'refund'` and the `Refund` row's id, deliberately — an
   * escrow-keyed posting could not be attributed back to a refund, which is why
   * "how much is still held" was not computable before. So a sum that filters
   * `refType: 'escrow'` cannot see refunds at all, and `DisputesService.heldFor`
   * filtered exactly that: after a dispute refund had settled it still reported
   * the whole escrow, and staff resolving a second dispute were shown a pot
   * that had already left.
   *
   * **Funded is not a column.** That copy also took the opening balance from
   * `escrow.amount`. This sums what the ledger actually says, which is the only
   * figure a settlement may be checked against.
   *
   * One implementation, because two answers to "what is held" is the shape of
   * every double-spend in this domain.
   */
  async heldAgainstEscrow(escrowId: string, db: Db = this.prisma): Promise<bigint> {
    const refunds = await db.refund.findMany({ where: { escrowId }, select: { id: true } });
    const entries = await db.ledgerEntry.findMany({
      where: {
        account: { type: LedgerAccountType.ESCROW_HELD },
        posting: {
          OR: [
            { refType: 'escrow', refId: escrowId },
            { refType: 'refund', refId: { in: refunds.map((r) => r.id) } },
          ],
        },
      },
      select: { direction: true, amount: true },
    });
    return entries.reduce(
      (sum, e) => sum + (e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount),
      0n,
    );
  }

  async balanceOf(accountId: string): Promise<bigint> {
    const rows = await this.prisma.ledgerEntry.groupBy({
      by: ['direction'],
      where: { accountId },
      _sum: { amount: true },
    });

    let balance = 0n;
    for (const row of rows) {
      const sum = row._sum.amount ?? 0n;
      balance += row.direction === LedgerDirection.CREDIT ? sum : -sum;
    }
    return balance;
  }

  /** Convenience: the spendable balance for a user. */
  async availableBalance(userId: string, currency = 'INR'): Promise<bigint> {
    const accountId = await this.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId, currency });
    return this.balanceOf(accountId);
  }

  /**
   * Every entry behind a balance, newest first — the answer to "why is this
   * number what it is".
   */
  async statement(accountId: string, take = 100) {
    return this.prisma.ledgerEntry.findMany({
      where: { accountId },
      include: { posting: { select: { description: true, refType: true, refId: true, createdAt: true } } },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /**
   * Every entry behind one of a person's own balances.
   *
   * Takes a **userId, never an accountId**. `statement` above addresses an
   * account directly and has no idea who owns it, so putting it on a route as
   * it stands would let anyone read anyone else's ledger by guessing an id —
   * which is why it had sat unexposed since it was written rather than being
   * wired up.
   *
   * A person who has never transacted has no account row yet. `accountFor`
   * would create one, and a read must not write: the honest answer to "why is
   * my balance what it is" when nothing has ever happened is an empty list.
   */
  async statementForUser(
    userId: string,
    which: 'available' | 'pending' = 'available',
    take = 100,
    currency = 'INR',
  ) {
    const type =
      which === 'pending' ? LedgerAccountType.USER_PENDING : LedgerAccountType.USER_AVAILABLE;

    const account = await this.prisma.ledgerAccount.findFirst({
      where: { type, userId, currency },
      select: { id: true },
    });
    if (!account) return [];

    return this.statement(account.id, take);
  }

  /**
   * The books balance when every posting balances, so the sum of *all* entries
   * across every account is zero. A non-zero result means something wrote
   * entries outside `post()`.
   */
  async reconcile(): Promise<{ balanced: boolean; difference: bigint }> {
    const rows = await this.prisma.ledgerEntry.groupBy({
      by: ['direction'],
      _sum: { amount: true },
    });

    let difference = 0n;
    for (const row of rows) {
      const sum = row._sum.amount ?? 0n;
      difference += row.direction === LedgerDirection.CREDIT ? sum : -sum;
    }
    return { balanced: difference === 0n, difference };
  }
}
