import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { decryptSecret } from '../auth/secret-crypto';
import { PrismaService } from '../common/prisma.service';

/**
 * The checks that decide whether a restored database is actually usable.
 *
 * ── Why this exists separately from /ops/integrity ─────────────────────
 *
 * Integrity answers "does the money add up", which a restore can pass while
 * still being unusable. The failure this catches is quieter: two-factor secrets
 * are AES-256-GCM ciphertext under a key that deliberately lives outside the
 * database, and decryption fails closed. Restore the database with a different
 * key and every enrolled user is locked out of their own account — the server
 * starts, the ledger balances, and nobody discovers it until people cannot sign
 * in.
 *
 * There is no way to detect that from the ciphertext alone. The only test is to
 * try, which is what this does.
 *
 * Read-only by construction: it decrypts in memory to check, and returns
 * counts. No secret, and no fragment of one, leaves this class.
 */
@Injectable()
export class RestoreCheckService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  async run() {
    const [users, twoFactor, escrows, postings] = await Promise.all([
      this.prisma.user.count(),
      this.checkTwoFactorSecrets(),
      this.checkEscrows(),
      this.prisma.ledgerPosting.count(),
    ]);

    const problems: string[] = [];
    if (users === 0) problems.push('no users — the restore may be of an empty database');
    if (twoFactor.undecryptable > 0) {
      problems.push(
        `${twoFactor.undecryptable} two-factor enrolment(s) cannot be decrypted — ` +
          'TWO_FACTOR_ENCRYPTION_KEY does not match the one in force when this backup was taken',
      );
    }
    if (escrows.withoutPostings > 0) {
      problems.push(
        `${escrows.withoutPostings} funded escrow(s) have no ledger postings — ` +
          'the restore is torn: the money rows survived and the entries explaining them did not',
      );
    }

    return {
      ok: problems.length === 0,
      problems,
      counts: { users, ledgerPostings: postings, escrows: escrows.total },
      twoFactor,
      // Says plainly what this does not cover, so a green result is not read as
      // more assurance than it is.
      alsoRun: '/ops/integrity — this check does not verify that balances reconcile',
    };
  }

  /**
   * Tries to decrypt every stored secret.
   *
   * The count of failures is the answer; the plaintext is discarded
   * immediately and never returned, logged or counted by value.
   */
  private async checkTwoFactorSecrets() {
    const key = this.config.get<string>('TWO_FACTOR_ENCRYPTION_KEY');
    const rows = await this.prisma.twoFactor.findMany({
      select: { secretEnc: true, enabled: true },
    });

    if (!key) {
      return {
        enrolled: rows.length,
        decryptable: 0,
        undecryptable: rows.length,
        note: 'TWO_FACTOR_ENCRYPTION_KEY is not configured on this server',
      };
    }

    let decryptable = 0;
    for (const row of rows) {
      try {
        decryptSecret(row.secretEnc, key);
        decryptable += 1;
      } catch {
        // Counted, not surfaced: which rows fail is not useful and naming a
        // user whose factor is broken is not something to put in a response.
      }
    }

    return {
      enrolled: rows.length,
      decryptable,
      undecryptable: rows.length - decryptable,
      note:
        rows.length === 0
          ? 'no two-factor enrolments to verify'
          : 'each stored secret was decrypted in memory and discarded',
    };
  }

  /**
   * Escrows that hold money but have no ledger posting behind them.
   *
   * A foreign key already guarantees an escrow points at a real campaign, so
   * that is not worth checking. This is the signature of a torn restore: the
   * row recording the money survived, the postings that explain it did not.
   * Balances can still look plausible, because what is missing is the evidence
   * rather than the total.
   */
  private async checkEscrows() {
    const total = await this.prisma.escrow.count();

    const funded = await this.prisma.escrow.findMany({
      where: { status: { in: ['FUNDED', 'PARTIAL_RELEASE', 'RELEASED'] as never } },
      select: { id: true },
    });

    let withoutPostings = 0;
    for (const escrow of funded) {
      const postings = await this.prisma.ledgerPosting.count({
        where: { refType: 'escrow', refId: escrow.id },
      });
      if (postings === 0) withoutPostings += 1;
    }

    return { total, settled: funded.length, withoutPostings };
  }
}
