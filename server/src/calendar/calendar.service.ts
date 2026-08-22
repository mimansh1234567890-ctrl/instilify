import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

@Injectable()
export class CalendarService {
  constructor(private prisma: PrismaService) {}

  async listEvents(
    userId: string,
    filters: { month?: number; year?: number; from?: string; to?: string; campaignId?: string; take?: number } = {},
  ) {
    const where: Prisma.CalendarEventWhereInput = {
      userId,
      ...(filters.campaignId && { campaignId: filters.campaignId }),
    };

    // Date range filter
    if (filters.month !== undefined && filters.year !== undefined) {
      const start = new Date(filters.year, filters.month - 1, 1);
      const end = new Date(filters.year, filters.month, 0, 23, 59, 59);
      where.startTime = { gte: start, lte: end };
    } else if (filters.from || filters.to) {
      where.startTime = {};
      if (filters.from) where.startTime.gte = new Date(filters.from);
      if (filters.to) where.startTime.lte = new Date(filters.to);
    }

    return this.prisma.calendarEvent.findMany({
      where,
      orderBy: { startTime: 'asc' },
      take: clampTake(filters.take ?? 100),
    });
  }

  async getEvent(userId: string, eventId: string) {
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, userId },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  async createEvent(
    userId: string,
    data: {
      title: string;
      description?: string;
      startTime: string;
      endTime?: string;
      allDay?: boolean;
      location?: string;
      meetingUrl?: string;
      color?: string;
      reminderMinutes?: number;
      campaignId?: string;
      milestoneId?: string;
      attendees?: string[];
    },
  ) {
    return this.prisma.calendarEvent.create({
      data: {
        userId,
        title: data.title.trim(),
        description: data.description?.trim() ?? '',
        startTime: new Date(data.startTime),
        endTime: data.endTime ? new Date(data.endTime) : null,
        allDay: data.allDay ?? false,
        location: data.location?.trim() ?? '',
        meetingUrl: data.meetingUrl?.trim() ?? '',
        color: data.color ?? '#7c5cfc',
        reminderMinutes: data.reminderMinutes ?? 30,
        campaignId: data.campaignId,
        milestoneId: data.milestoneId,
        attendees: data.attendees ?? [],
      },
    });
  }

  async updateEvent(
    userId: string,
    eventId: string,
    data: Partial<{
      title: string;
      description: string;
      startTime: string;
      endTime: string;
      allDay: boolean;
      location: string;
      meetingUrl: string;
      color: string;
      reminderMinutes: number;
      attendees: string[];
    }>,
  ) {
    const existing = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, userId },
    });
    if (!existing) throw new NotFoundException('Event not found');

    const update: any = {};
    if (data.title !== undefined) update.title = data.title.trim();
    if (data.description !== undefined) update.description = data.description.trim();
    if (data.startTime !== undefined) update.startTime = new Date(data.startTime);
    if (data.endTime !== undefined) update.endTime = new Date(data.endTime);
    if (data.allDay !== undefined) update.allDay = data.allDay;
    if (data.location !== undefined) update.location = data.location.trim();
    if (data.meetingUrl !== undefined) update.meetingUrl = data.meetingUrl.trim();
    if (data.color !== undefined) update.color = data.color;
    if (data.reminderMinutes !== undefined) update.reminderMinutes = data.reminderMinutes;
    if (data.attendees !== undefined) update.attendees = data.attendees;

    return this.prisma.calendarEvent.update({
      where: { id: eventId },
      data: update,
    });
  }

  async deleteEvent(userId: string, eventId: string) {
    const existing = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, userId },
    });
    if (!existing) throw new NotFoundException('Event not found');

    await this.prisma.calendarEvent.delete({ where: { id: eventId } });
    return { deleted: true };
  }

  async getUpcoming(userId: string, days = 7) {
    const now = new Date();
    const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    return this.prisma.calendarEvent.findMany({
      where: { userId, startTime: { gte: now, lte: end } },
      orderBy: { startTime: 'asc' },
      take: 50,
    });
  }
}
