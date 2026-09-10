import { Injectable, NotFoundException } from '@nestjs/common';

import { RevokeReason } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';

/**
 * Signed-in devices, read off the record that already governs them.
 *
 * A session here *is* a RefreshToken row. Rotation, revocation and stolen-token
 * replay detection all act on that table, so anything else claiming to be a
 * session list would be a second truth — and the two would drift the first time
 * one path revoked without the other.
 *
 * Nothing in this file returns token material. The row holds a SHA-256 of the
 * refresh token and that hash is as sensitive as the token for the purpose of
 * recognising it, so the id is the only handle a client ever gets.
 */
@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Every session that could still be used, newest first.
   *
   * Revoked and expired rows are excluded rather than shown greyed out: the
   * question a person is asking is "what can get into my account right now",
   * and a list padded with dead entries makes the live ones harder to see.
   */
  async list(userId: string, currentRefreshTokenHash?: string) {
    const rows = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: {
        id: true,
        device: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        tokenHash: true,
      },
    });

    return rows.map(({ tokenHash, ...row }) => ({
      ...row,
      /**
       * Sessions created before this metadata existed have none, and inventing
       * a plausible device string would be a lie a user might act on — they
       * would revoke the wrong one. Null says "we do not know".
       */
      device: row.device ?? null,
      userAgent: row.userAgent ?? null,
      ipAddress: row.ipAddress ?? null,
      current: currentRefreshTokenHash ? tokenHash === currentRefreshTokenHash : false,
    }));
  }

  /**
   * Ends one session.
   *
   * Scoped by userId in the same query rather than fetched-then-checked: a
   * separate ownership check is a race, and it also leaks existence through the
   * difference between "not yours" and "not found". Someone else's session id
   * is simply not found.
   *
   * Idempotent — revoking an already-revoked session is not an error, because
   * from the caller's point of view the outcome they asked for is true.
   */
  async revoke(userId: string, sessionId: string): Promise<void> {
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: sessionId, userId },
      // Recorded as the user's own decision, so this token reappearing later
      // rejects that one request instead of ending every other session.
      data: { revokedAt: new Date(), revokedReason: RevokeReason.USER_REVOKED },
    });

    if (claimed.count === 0) {
      const exists = await this.prisma.refreshToken.findFirst({
        where: { id: sessionId, userId },
        select: { id: true },
      });
      if (!exists) throw new NotFoundException('Session not found');
    }
  }

  /**
   * Signs out everywhere except here.
   *
   * One statement, so there is no window in which some sessions are gone and
   * others are not. The current session is identified by its token hash rather
   * than by an id supplied by the caller — otherwise a client could name
   * somebody else's session as "current" and keep it alive.
   */
  async revokeOthers(userId: string, currentRefreshTokenHash?: string): Promise<{ revoked: number }> {
    const result = await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentRefreshTokenHash ? { tokenHash: { not: currentRefreshTokenHash } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: RevokeReason.USER_REVOKED },
    });
    return { revoked: result.count };
  }

  /**
   * Stamps a session with who is using it and when.
   *
   * Called as each refresh token is issued — at sign-in and again on every
   * rotation, since rotation writes a new row. Nothing wrote `device`,
   * `ipAddress`, `userAgent` or `lastUsedAt` at all before this, so `list()`
   * returned null for all three on every session and ordered them by a column
   * that was null for every row. A screen whose whole purpose is "spot the
   * session that is not yours" showed nothing to tell them apart.
   *
   * `device` stays whatever the caller passes and is never derived from the
   * user agent: a guessed device name is a lie somebody acts on, and they
   * revoke the wrong session.
   *
   * Best-effort: a failure here must not cost someone their sign-in, since the
   * only thing lost is a timestamp in a list.
   */
  async touch(
    tokenHash: string,
    meta: { device?: string | null; ipAddress?: string | null; userAgent?: string | null } = {},
  ) {
    await this.prisma.refreshToken
      .updateMany({
        where: { tokenHash },
        data: {
          lastUsedAt: new Date(),
          ...(meta.device ? { device: meta.device } : {}),
          ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
          ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
        },
      })
      .catch(() => undefined);
  }
}
