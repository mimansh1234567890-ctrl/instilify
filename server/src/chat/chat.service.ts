import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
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

    // An existing thread is never closed off. The preference governs who may
    // open one; withdrawing it should not strand a conversation already under
    // way, possibly one with a live deal in it.
    if (existing) return existing;

    await this.assertMayOpenConversation(userIdA, userIdB);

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

  /**
   * Whether this person is open to being messaged out of the blue.
   *
   * The switch offering this says "allow verified brands to message you
   * directly without an active campaign", so that is exactly what is enforced:
   * turning it off blocks cold approaches and nothing else. Anyone already
   * working with the creator — an application to their campaign, a contract, or
   * escrow between them — can still start a thread, because the setting was
   * never a claim that they could not.
   */
  private async assertMayOpenConversation(initiatorId: string, recipientId: string) {
    // Absent means default, and the default is to allow.
    const privacy = await this.prisma.privacyPreference.findUnique({
      where: { userId: recipientId },
      select: { allowDirectMessages: true },
    });
    if (privacy?.allowDirectMessages !== false) return;

    const [contracts, applications] = await Promise.all([
      this.prisma.contract.count({
        where: {
          OR: [
            { brandId: initiatorId, creatorId: recipientId },
            { brandId: recipientId, creatorId: initiatorId },
          ],
        },
      }),
      this.prisma.campaignApplication.count({
        where: {
          OR: [
            { creatorId: recipientId, campaign: { brandId: initiatorId } },
            { creatorId: initiatorId, campaign: { brandId: recipientId } },
          ],
        },
      }),
    ]);

    if (contracts === 0 && applications === 0) {
      throw new ForbiddenException(
        'This person only accepts messages from brands they are already working with',
      );
    }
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

  /**
   * Everyone reading or writing a conversation must be in it.
   *
   * Neither read nor write checked this: the conversation id was taken from
   * the request and used directly, so any authenticated user could page
   * through anyone's messages, and post into them, by guessing or replaying an
   * id. Brand/creator negotiations run through here, so that is deal terms and
   * contact details.
   *
   * A non-member is told the conversation does not exist, matching how
   * contracts, disputes and uploads answer — the status code should not
   * confirm that an id is real.
   */
  private async assertMember(conversationId: string, userId: string) {
    const member = await this.prisma.conversationMember.findFirst({
      where: { conversationId, userId },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Conversation not found');
  }

  async getMessages(conversationId: string, userId: string, cursor?: string, limit = 50) {
    await this.assertMember(conversationId, userId);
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
    await this.assertMember(conversationId, senderId);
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

  /** Whether this user is in the conversation. Cheap, for socket events. */
  async isMember(conversationId: string, userId: string): Promise<boolean> {
    const row = await this.prisma.conversationMember.findFirst({
      where: { conversationId, userId },
      select: { id: true },
    });
    return row !== null;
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
