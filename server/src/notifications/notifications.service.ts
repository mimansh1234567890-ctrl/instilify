import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma.service';
import { NotificationType } from '@prisma/client';
import Expo, { ExpoPushMessage } from 'expo-server-sdk';

import { pushAllowed } from './push-preferences';
import { clampPage, clampTake } from '../common/pagination';

@Injectable()
export class NotificationsService {
  private readonly log = new Logger(NotificationsService.name);
  private expo: Expo;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {
    this.expo = new Expo({ accessToken: config.get('EXPO_ACCESS_TOKEN') });
  }

  /**
   * Create an in-app notification and, if they want it, push.
   *
   * The record is written either way. A preference governs the interruption,
   * never the history — see `push-preferences.ts` for why, and for the two
   * categories that cannot be turned off.
   */
  async create(userId: string, type: NotificationType, title: string, body: string, data?: any) {
    const notification = await this.prisma.notification.create({
      data: { userId, type, title, body, data },
    });

    // Send push notification
    const [user, preferences] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { pushToken: true } }),
      this.prisma.notificationPreference.findUnique({
        where: { userId },
        select: {
          pushCampaign: true, pushApplication: true, pushMessage: true,
          pushContract: true, pushReview: true, pushMilestone: true, pushSystem: true,
        },
      }),
    ]);

    if (!pushAllowed(type, preferences)) return notification;

    if (user?.pushToken && Expo.isExpoPushToken(user.pushToken)) {
      const message: ExpoPushMessage = {
        to: user.pushToken,
        title,
        body,
        data: data || {},
        sound: 'default',
        badge: await this.getUnreadCount(userId),
      };
      try {
        /**
         * A ticket, checked — not a call that returned.
         *
         * `sendPushNotificationsAsync` resolves happily while handing back a
         * ticket whose `status` is `error`: an unregistered device, a token
         * that belongs to another project, a message too large. Recording a
         * send on "the call did not throw" would mark those delivered.
         */
        const [ticket] = await this.expo.sendPushNotificationsAsync([message]);
        if (ticket?.status === 'ok') {
          /**
           * `sentPush` existed as a column and nothing ever wrote it, so it
           * was `false` on every notification ever created — and "did they get
           * told?" had no answer anywhere. It answers now, and it means what
           * it says: Expo accepted this one for delivery. Not that a phone lit
           * up, which nobody can know from here.
           */
          await this.prisma.notification.update({
            where: { id: notification.id },
            data: { sentPush: true },
          });
        } else if (ticket?.status === 'error') {
          // The token, never the message: a push token is a credential.
          this.log.warn(`Push rejected for notification ${notification.id}: ${ticket.details?.error ?? 'unknown'}`);
        }
      } catch (err) {
        this.log.error(`Push notification failed: ${err}`);
      }
    }

    return notification;
  }

  /**
   * On for everything, which is what an account with no row has.
   *
   * PAYMENT and ESCROW are absent here as they are absent from the table: the
   * screen has nothing to draw a switch from, so it cannot draw one that does
   * nothing.
   */
  static readonly PUSH_DEFAULTS = {
    pushCampaign: true,
    pushApplication: true,
    pushMessage: true,
    pushContract: true,
    pushReview: true,
    pushMilestone: true,
    pushSystem: true,
  };

  /** What this user has chosen, falling back to the defaults. */
  async preferences(userId: string) {
    const row = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return Object.fromEntries(
      Object.entries(NotificationsService.PUSH_DEFAULTS).map(([key, fallback]) => [
        key,
        (row as Record<string, unknown> | null)?.[key] ?? fallback,
      ]),
    ) as typeof NotificationsService.PUSH_DEFAULTS;
  }

  /**
   * Saves a partial change.
   *
   * Upserts because the row is created lazily — an account only gets one when
   * it first turns something off, so the common case never writes. Only the
   * keys actually sent are applied, so a client that knows about six of these
   * cannot reset the seventh by omission.
   */
  async updatePreferences(
    userId: string,
    patch: Partial<typeof NotificationsService.PUSH_DEFAULTS>,
  ) {
    const allowed = new Set(Object.keys(NotificationsService.PUSH_DEFAULTS));
    const changes = Object.fromEntries(
      Object.entries(patch).filter(([k, v]) => allowed.has(k) && typeof v === 'boolean'),
    );

    await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...changes },
      update: changes,
    });

    return this.preferences(userId);
  }

  async findAll(userId: string, filters?: { type?: NotificationType; page?: number; limit?: number }) {
    const page = clampPage(filters?.page);
    const limit = clampTake(filters?.limit ?? 30);

    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          userId,
          ...(filters?.type && { type: filters.type }),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({
        where: { userId, ...(filters?.type && { type: filters.type }) },
      }),
    ]);

    return { notifications, total, page, totalPages: Math.ceil(total / limit) };
  }

  async markRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { read: true },
    });
  }

  async markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, read: false } });
  }
}
