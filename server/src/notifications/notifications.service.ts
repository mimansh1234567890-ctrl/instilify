import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma.service';
import { NotificationType } from '@prisma/client';
import Expo, { ExpoPushMessage } from 'expo-server-sdk';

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

  /** Create an in-app notification and optionally send push. */
  async create(userId: string, type: NotificationType, title: string, body: string, data?: any) {
    const notification = await this.prisma.notification.create({
      data: { userId, type, title, body, data },
    });

    // Send push notification
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { pushToken: true } });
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
        await this.expo.sendPushNotificationsAsync([message]);
      } catch (err) {
        this.log.error(`Push notification failed: ${err}`);
      }
    }

    return notification;
  }

  async findAll(userId: string, filters?: { type?: NotificationType; page?: number; limit?: number }) {
    const page = filters?.page || 1;
    const limit = filters?.limit || 30;

    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          userId,
          ...(filters?.type && { type: filters.type }),
        },
        orderBy: { createdAt: 'desc' },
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
