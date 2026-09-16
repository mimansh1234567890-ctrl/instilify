import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { clampTake, clampWindow } from '../common/pagination';

/** A year of lookahead; the screen shows a week. */
const MAX_UPCOMING_DAYS = 365;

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

    /*
     * Every branch here builds a `Date` out of something the caller sent, and
     * Prisma rejects an invalid `Date` rather than ignoring it — so `?from=abc`,
     * or a year far enough out that the date does not exist, answered a list
     * request with a 500. A date the server cannot read is the caller's mistake
     * and should say so.
     */
    const checked = (d: Date, field: string) => {
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`\`${field}\` is not a date we can read`);
      return d;
    };

    // Date range filter
    if (filters.month !== undefined && filters.year !== undefined) {
      const start = checked(new Date(filters.year, filters.month - 1, 1), 'year');
      const end = checked(new Date(filters.year, filters.month, 0, 23, 59, 59), 'year');
      where.startTime = { gte: start, lte: end };
    } else if (filters.from || filters.to) {
      where.startTime = {};
      if (filters.from) where.startTime.gte = checked(new Date(filters.from), 'from');
      if (filters.to) where.startTime.lte = checked(new Date(filters.to), 'to');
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
    const end = new Date(now.getTime() + clampWindow(days, 7, MAX_UPCOMING_DAYS) * 24 * 60 * 60 * 1000);
    return this.prisma.calendarEvent.findMany({
      where: { userId, startTime: { gte: now, lte: end } },
      orderBy: { startTime: 'asc' },
      take: 50,
    });
  }
}
