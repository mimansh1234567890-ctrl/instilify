import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { MessageType } from '@prisma/client';

@Injectable()
export class ChatService {
  constructor(private prisma: PrismaService) {}

  async getOrCreateConversation(userIdA: string, userIdB: string) {
    // Find existing conversation between these two users
    const existing = await this.prisma.conversation.findFirst({
      where: {
        AND: [
          { members: { some: { userId: userIdA } } },
          { members: { some: { userId: userIdB } } },
        ],
      },
      include: {
        members: { include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true } } } },
      },
    });

    if (existing) return existing;

    // Create new conversation
    return this.prisma.conversation.create({
      data: {
        members: {
          createMany: {
            data: [{ userId: userIdA }, { userId: userIdB }],
          },
        },
      },
      include: {
        members: { include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true } } } },
      },
    });
  }

  async getConversations(userId: string) {
    const convos = await this.prisma.conversation.findMany({
      where: { members: { some: { userId } } },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
        },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Add unread count per conversation
    return Promise.all(convos.map(async (c) => {
      const myMembership = c.members.find(u => u.userId === userId);
      const unreadCount = await this.prisma.message.count({
        where: {
          conversationId: c.id,
          senderId: { not: userId },
          createdAt: { gt: myMembership?.lastReadAt || new Date(0) },
        },
      });
      return { ...c, unreadCount };
    }));
  }

  async getMessages(conversationId: string, cursor?: string, limit = 50) {
    return this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: limit,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: {
        sender: { select: { id: true, name: true, handle: true, avatarUrl: true } },
      },
    });
  }

  async sendMessage(conversationId: string, senderId: string, text: string, mediaUrl?: string) {
    const [message] = await this.prisma.$transaction([
      this.prisma.message.create({
        data: {
          conversationId,
          senderId,
          content: text,
          type: MessageType.TEXT,
          mediaUrl,
        },
        include: {
          sender: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      }),
      this.prisma.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date(), lastMessageAt: new Date() },
      }),
    ]);
    return message;
  }

  async markRead(conversationId: string, userId: string) {
    await this.prisma.conversationMember.updateMany({
      where: { conversationId, userId },
      data: { lastReadAt: new Date(), unreadCount: 0 },
    });
  }

  async getOtherUsers(conversationId: string, userId: string) {
    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId, userId: { not: userId } },
      include: { user: { select: { id: true, pushToken: true } } },
    });
    return members.map(m => m.user);
  }
}
