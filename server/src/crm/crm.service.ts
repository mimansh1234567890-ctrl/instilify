import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { emailMatches } from '../common/email';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

/**
 * Full CRM: contacts, deals, activities, tags, follow-up queue.
 *
 * Built on the `CrmContact`, `CrmDeal` and `CrmActivity` models that already
 * exist in the schema. Everything is scoped to the authenticated user, and
 * org-scoped when the user belongs to one.
 */
@Injectable()
export class CrmService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ── Contacts ──────────────────────────────────────────────────────────

  async listContacts(
    userId: string,
    orgId: string | null,
    filters: {
      search?: string;
      stage?: string;
      tag?: string;
      source?: string;
      cursor?: string;
      take?: number;
    } = {},
  ) {
    const where: Prisma.CrmContactWhereInput = {
      ownerId: userId,
      deletedAt: null,
      ...(orgId && { orgId }),
      ...(filters.stage && { stage: filters.stage }),
      ...(filters.source && { source: filters.source }),
      ...(filters.tag && { tags: { has: filters.tag } }),
      ...(filters.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' as const } },
          { email: { contains: filters.search, mode: 'insensitive' as const } },
          { company: { contains: filters.search, mode: 'insensitive' as const } },
        ],
      }),
    };

    const contacts = await this.prisma.crmContact.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: clampTake(filters.take),
      ...(filters.cursor && { cursor: { id: filters.cursor }, skip: 1 }),
    });

    const total = await this.prisma.crmContact.count({ where });
    return { contacts, total, cursor: contacts.at(-1)?.id ?? null };
  }

  async getContact(userId: string, contactId: string) {
    const contact = await this.prisma.crmContact.findFirst({
      where: { id: contactId, ownerId: userId, deletedAt: null },
      include: {
        deals: { orderBy: { updatedAt: 'desc' }, take: 10 },
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!contact) throw new NotFoundException('Contact not found');
    return contact;
  }

  async createContact(
    userId: string,
    orgId: string | null,
    data: {
      name: string;
      email?: string;
      phone?: string;
      company?: string;
      title?: string;
      source?: string;
      stage?: string;
      tags?: string[];
      notes?: string;
    },
  ) {
    let linkedUserId: string | undefined;
    if (data.email) {
      // Matched without case for the same reason the team invite is: a contact
      // whose address differs only in case is the same person, and failing to
      // link is silent — the contact is simply created unlinked.
      const existing = await this.prisma.user.findFirst({
        where: { email: emailMatches(data.email) },
        select: { id: true },
      });
      if (existing) linkedUserId = existing.id;
    }

    const contact = await this.prisma.crmContact.create({
      data: {
        ownerId: userId,
        orgId,
        linkedUserId,
        name: data.name.trim(),
        email: data.email?.trim(),
        phone: data.phone?.trim(),
        company: data.company?.trim(),
        title: data.title?.trim(),
        source: data.source ?? 'manual',
        stage: data.stage ?? 'lead',
        tags: this.cleanTags(data.tags),
        notes: data.notes?.trim() ?? '',
      },
    });

    await this.audit.record({
      userId,
      action: 'crm.contact.created',
      resourceType: 'crm_contact',
      resourceId: contact.id,
    });

    return contact;
  }

  async updateContact(userId: string, contactId: string, data: Partial<{
    name: string;
    email: string;
    phone: string;
    company: string;
    title: string;
    stage: string;
    tags: string[];
    notes: string;
    customFields: any;
  }>) {
    const existing = await this.prisma.crmContact.findFirst({
      where: { id: contactId, ownerId: userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Contact not found');

    const update: Prisma.CrmContactUpdateInput = {};
    if (data.name !== undefined) update.name = data.name.trim();
    if (data.email !== undefined) update.email = data.email.trim();
    if (data.phone !== undefined) update.phone = data.phone.trim();
    if (data.company !== undefined) update.company = data.company.trim();
    if (data.title !== undefined) update.title = data.title.trim();
    if (data.stage !== undefined) update.stage = data.stage;
    if (data.tags !== undefined) update.tags = this.cleanTags(data.tags);
    if (data.notes !== undefined) update.notes = data.notes.trim();
    if (data.customFields !== undefined) update.customFields = data.customFields;

    const contact = await this.prisma.crmContact.update({
      where: { id: contactId },
      data: update,
    });

    await this.audit.record({
      userId,
      action: 'crm.contact.updated',
      resourceType: 'crm_contact',
      resourceId: contact.id,
      changes: { before: { stage: existing.stage }, after: { stage: contact.stage } },
    });

    return contact;
  }

  async deleteContact(userId: string, contactId: string) {
    const result = await this.prisma.crmContact.updateMany({
      where: { id: contactId, ownerId: userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (result.count === 0) throw new NotFoundException('Contact not found');

    await this.audit.record({
      userId,
      action: 'crm.contact.deleted',
      resourceType: 'crm_contact',
      resourceId: contactId,
    });

    return { deleted: true };
  }

  // ── Deals ─────────────────────────────────────────────────────────────

  async listDeals(
    userId: string,
    orgId: string | null,
    filters: { stage?: string; pipeline?: string; contactId?: string; cursor?: string; take?: number } = {},
  ) {
    const where: Prisma.CrmDealWhereInput = {
      ownerId: userId,
      ...(orgId && { orgId }),
      ...(filters.stage && { stage: filters.stage }),
      ...(filters.pipeline && { pipeline: filters.pipeline }),
      ...(filters.contactId && { contactId: filters.contactId }),
    };

    const deals = await this.prisma.crmDeal.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: clampTake(filters.take),
      ...(filters.cursor && { cursor: { id: filters.cursor }, skip: 1 }),
      include: { contact: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    });

    const total = await this.prisma.crmDeal.count({ where });
    return { deals, total };
  }

  /**
   * A contact or deal id arriving in a request body is a claim, not a fact.
   *
   * Both are written straight onto the new row, and both are read back with the
   * linked record joined in: `listDeals` includes the contact's name and email,
   * `listActivities` the deal's title. So an id belonging to someone else,
   * accepted here, puts that person's CRM data on the caller's own screen —
   * `ownerId` on the new row says the caller owns it, and the join says nothing
   * about who owns what it points at.
   *
   * Not-found rather than forbidden: an id the caller may not see should not be
   * confirmed to exist.
   */
  private async ownedContactId(userId: string, contactId?: string) {
    if (contactId === undefined) return undefined;
    const contact = await this.prisma.crmContact.findFirst({
      where: { id: contactId, ownerId: userId, deletedAt: null },
      select: { id: true },
    });
    if (!contact) throw new NotFoundException('Contact not found');
    return contact.id;
  }

  private async ownedDealId(userId: string, dealId?: string) {
    if (dealId === undefined) return undefined;
    const deal = await this.prisma.crmDeal.findFirst({
      where: { id: dealId, ownerId: userId },
      select: { id: true },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    return deal.id;
  }

  async createDeal(
    userId: string,
    orgId: string | null,
    data: {
      title: string;
      contactId?: string;
      campaignId?: string;
      value?: number;
      stage?: string;
      pipeline?: string;
      probability?: number;
      closeDate?: string;
    },
  ) {
    const contactId = await this.ownedContactId(userId, data.contactId);

    const deal = await this.prisma.crmDeal.create({
      data: {
        ownerId: userId,
        orgId,
        contactId,
        campaignId: data.campaignId,
        title: data.title.trim(),
        value: BigInt(data.value ?? 0),
        stage: data.stage ?? 'prospect',
        pipeline: data.pipeline ?? 'default',
        probability: data.probability ?? 50,
        closeDate: data.closeDate ? new Date(data.closeDate) : null,
      },
    });

    await this.audit.record({
      userId,
      action: 'crm.deal.created',
      resourceType: 'crm_deal',
      resourceId: deal.id,
    });

    return deal;
  }

  async updateDeal(userId: string, dealId: string, data: Partial<{
    title: string;
    value: number;
    stage: string;
    pipeline: string;
    probability: number;
    closeDate: string;
    lostReason: string;
  }>) {
    const existing = await this.prisma.crmDeal.findFirst({
      where: { id: dealId, ownerId: userId },
    });
    if (!existing) throw new NotFoundException('Deal not found');

    const now = new Date();
    const update: Prisma.CrmDealUpdateInput = {};
    if (data.title !== undefined) update.title = data.title.trim();
    if (data.value !== undefined) update.value = BigInt(data.value);
    if (data.stage !== undefined) {
      update.stage = data.stage;
      if (data.stage === 'won') update.wonAt = now;
      if (data.stage === 'lost') { update.lostAt = now; update.lostReason = data.lostReason?.trim() ?? ''; }
    }
    if (data.pipeline !== undefined) update.pipeline = data.pipeline;
    if (data.probability !== undefined) update.probability = data.probability;
    if (data.closeDate !== undefined) update.closeDate = new Date(data.closeDate);

    const deal = await this.prisma.crmDeal.update({
      where: { id: dealId },
      data: update,
    });

    await this.audit.record({
      userId,
      action: 'crm.deal.updated',
      resourceType: 'crm_deal',
      resourceId: deal.id,
      changes: { before: { stage: existing.stage }, after: { stage: deal.stage } },
    });

    return deal;
  }

  async getDeal(userId: string, dealId: string) {
    const deal = await this.prisma.crmDeal.findFirst({
      where: { id: dealId, ownerId: userId },
      include: {
        contact: { select: { id: true, name: true, email: true, avatarUrl: true } },
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    return deal;
  }

  // ── Activities ────────────────────────────────────────────────────────

  async listActivities(
    userId: string,
    filters: { contactId?: string; dealId?: string; type?: string; completed?: boolean; cursor?: string; take?: number } = {},
  ) {
    const where: Prisma.CrmActivityWhereInput = {
      ownerId: userId,
      ...(filters.contactId && { contactId: filters.contactId }),
      ...(filters.dealId && { dealId: filters.dealId }),
      ...(filters.type && { type: filters.type }),
      ...(filters.completed !== undefined && { completed: filters.completed }),
    };

    return this.prisma.crmActivity.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampTake(filters.take),
      ...(filters.cursor && { cursor: { id: filters.cursor }, skip: 1 }),
      include: {
        contact: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
  }

  async createActivity(
    userId: string,
    data: {
      type: string;
      title: string;
      description?: string;
      contactId?: string;
      dealId?: string;
      dueDate?: string;
    },
  ) {
    const contactId = await this.ownedContactId(userId, data.contactId);
    const dealId = await this.ownedDealId(userId, data.dealId);

    return this.prisma.crmActivity.create({
      data: {
        ownerId: userId,
        type: data.type,
        title: data.title.trim(),
        description: data.description?.trim() ?? '',
        contactId,
        dealId,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
      },
    });
  }

  async completeActivity(userId: string, activityId: string) {
    const activity = await this.prisma.crmActivity.findFirst({
      where: { id: activityId, ownerId: userId },
    });
    if (!activity) throw new NotFoundException('Activity not found');

    return this.prisma.crmActivity.update({
      where: { id: activityId },
      data: { completed: true, completedAt: new Date() },
    });
  }

  // ── Tags & Segments ───────────────────────────────────────────────────

  async getTagsAndSegments(userId: string) {
    const contacts = await this.prisma.crmContact.findMany({
      where: { ownerId: userId, deletedAt: null },
      select: { tags: true, stage: true },
    });

    const tagCounts = new Map<string, number>();
    for (const c of contacts) {
      for (const tag of c.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const tags = [...tagCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    const stageCounts = new Map<string, number>();
    for (const c of contacts) {
      stageCounts.set(c.stage, (stageCounts.get(c.stage) ?? 0) + 1);
    }
    const stages = [...stageCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    return { tags, stages, totalContacts: contacts.length };
  }

  // ── Follow-up Queue ───────────────────────────────────────────────────

  async getFollowUpQueue(userId: string) {
    const now = new Date();
    const activities = await this.prisma.crmActivity.findMany({
      where: {
        ownerId: userId,
        completed: false,
        dueDate: { lte: now },
      },
      orderBy: { dueDate: 'asc' },
      take: 50,
      include: {
        /* `phone` is here because the follow-up queue offers a WhatsApp action
           and had no number to open it with, so the button marked the task
           done and claimed it had sent something. */
        contact: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true, stage: true } },
        deal: { select: { id: true, title: true, stage: true, value: true } },
      },
    });

    const staleContacts = await this.prisma.crmContact.findMany({
      where: {
        ownerId: userId,
        deletedAt: null,
        stage: { in: ['contacted', 'negotiating', 'active'] },
        lastContacted: { lt: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { lastContacted: 'asc' },
      take: 20,
    });

    return { overdueTasks: activities, staleContacts };
  }

  // ── Outreach Templates ────────────────────────────────────────────────

  getOutreachTemplates() {
    return [
      {
        id: 'cold-intro',
        name: 'Cold Introduction',
        category: 'outreach',
        subject: 'Partnership Opportunity with {{brand}}',
        body: 'Hi {{name}},\n\nI came across your work and was really impressed by your content in {{niche}}. I\'d love to explore a potential collaboration.\n\nWould you be open to a quick chat this week?\n\nBest,\n{{sender}}',
      },
      {
        id: 'follow-up',
        name: 'Follow Up',
        category: 'follow-up',
        subject: 'Following up on our conversation',
        body: 'Hi {{name}},\n\nJust wanted to follow up on our recent conversation about working together. Let me know if you had any questions about the campaign details I shared.\n\nLooking forward to hearing from you!\n\nBest,\n{{sender}}',
      },
      {
        id: 'rebook',
        name: 'Rebook Creator',
        category: 'rebook',
        subject: 'Let\'s work together again!',
        body: 'Hi {{name}},\n\nOur last campaign together was a great success, and I\'d love to work with you again on an upcoming project.\n\nWould you be available for a new collaboration starting {{date}}?\n\nBest,\n{{sender}}',
      },
      {
        id: 'thank-you',
        name: 'Post-Campaign Thank You',
        category: 'post-campaign',
        subject: 'Thank you for the amazing work!',
        body: 'Hi {{name}},\n\nI just wanted to say a huge thank you for your incredible work on our recent campaign. The results exceeded our expectations.\n\nI\'ve left you a review on Instilify. Looking forward to working together again!\n\nBest,\n{{sender}}',
      },
      {
        id: 'negotiation',
        name: 'Counter-Offer',
        category: 'negotiation',
        subject: 'Regarding our partnership terms',
        body: 'Hi {{name}},\n\nThank you for your proposal. I\'ve reviewed the terms and would like to suggest a few adjustments:\n\n- Budget: {{amount}}\n- Timeline: {{timeline}}\n- Deliverables: {{deliverables}}\n\nLet me know your thoughts.\n\nBest,\n{{sender}}',
      },
    ];
  }

  // ── Internals ─────────────────────────────────────────────────────────

  private cleanTags(tags?: string[]) {
    if (!tags) return [];
    const cleaned = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (cleaned.length > 20) throw new BadRequestException('Too many tags');
    if (cleaned.some((t) => t.length > 32)) throw new BadRequestException('Tags must be short');
    return cleaned;
  }
}
