import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * Contract templates: the terms a brand writes once and reuses.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `ContractTemplate` has been in the schema since the contracts module
 * landed, `Contract.templateId` points at it, and **nothing has ever written
 * or read a row**. Every contract has been drafted from an empty box. A brand
 * running its fourth campaign this quarter has retyped the same clauses four
 * times, and any divergence between those four is invisible until somebody
 * disputes one.
 *
 * ── Scoping, and why it is not what you would guess ────────────────────
 *
 * The model carries `orgId`, and **no `brandId`**. That is a real constraint,
 * not an oversight to route around: a template belongs to an *organisation*,
 * which is the thing that has more than one person in it and therefore the
 * thing that benefits from a shared form of words.
 *
 * So a brand sees exactly two sets:
 *
 *   - its own organisation's templates, and
 *   - the platform defaults (`orgId: null`, `isDefault: true`).
 *
 * A brand with no organisation gets only the defaults, and can create nothing.
 * Adding a `brandId` column to change that is a schema decision, not one this
 * service should make on its own by inventing a column.
 *
 * ── Variables ──────────────────────────────────────────────────────────
 *
 * `content` carries `{{key}}` placeholders and `variables` describes them.
 * Substitution is a plain string replace of an exact `{{key}}` token — no
 * expression language, no nesting, and a value containing `{{` is not
 * re-scanned. A contract is a legal document; the least clever mechanism that
 * works is the correct one.
 */

/** One declared placeholder in a template's body. */
export type TemplateVariable = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date';
  required: boolean;
};

export type TemplateDraft = {
  name: string;
  description?: string;
  content: string;
  variables?: TemplateVariable[];
  category?: string;
};

/** `{{some_key}}` — letters, digits and underscores, nothing else. */
const TOKEN = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

@Injectable()
export class ContractTemplatesService {
  constructor(private prisma: PrismaService) {}

  /**
   * Every `{{key}}` the body actually uses.
   *
   * Read from the CONTENT, not from the declared `variables` list. The two can
   * disagree — someone edits the body and forgets the list — and when they do,
   * the body is the truth about what has to be filled in.
   */
  static tokensIn(content: string): string[] {
    return [...new Set([...content.matchAll(TOKEN)].map((m) => m[1]))];
  }

  private async orgOf(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { orgId: true },
    });
    return user?.orgId ?? null;
  }

  /** A brand's own templates, plus the platform defaults, newest first. */
  async list(userId: string) {
    const orgId = await this.orgOf(userId);
    const rows = await this.prisma.contractTemplate.findMany({
      where: {
        OR: [
          { isDefault: true, orgId: null },
          ...(orgId ? [{ orgId }] : []),
        ],
      },
      orderBy: [{ isDefault: 'desc' }, { usageCount: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      category: t.category,
      /** True for the platform's own, which nobody may edit or delete. */
      isDefault: t.isDefault,
      usageCount: t.usageCount,
      variables: (t.variables as unknown as TemplateVariable[]) ?? [],
      /** Present on the detail read only; a list of full contract bodies is a
       *  lot of text nobody is reading yet. */
      content: undefined as string | undefined,
    }));
  }

  /** One template, if this user is allowed to see it. */
  async get(userId: string, id: string) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('That template does not exist');

    const orgId = await this.orgOf(userId);
    const mine = t.orgId !== null && t.orgId === orgId;
    const platform = t.isDefault && t.orgId === null;
    if (!mine && !platform) throw new NotFoundException('That template does not exist');

    return {
      id: t.id,
      name: t.name,
      description: t.description,
      category: t.category,
      isDefault: t.isDefault,
      usageCount: t.usageCount,
      content: t.content,
      variables: (t.variables as unknown as TemplateVariable[]) ?? [],
      /** What the body actually asks for, which is what a form should render. */
      tokens: ContractTemplatesService.tokensIn(t.content),
    };
  }

  async create(userId: string, draft: TemplateDraft) {
    const orgId = await this.orgOf(userId);
    if (!orgId) {
      throw new ForbiddenException(
        'Templates belong to an organisation. Create or join one first.',
      );
    }
    if (!draft.name?.trim()) throw new BadRequestException('A template needs a name');
    if (!draft.content?.trim()) throw new BadRequestException('A template needs a body');

    return this.prisma.contractTemplate.create({
      data: {
        orgId,
        name: draft.name.trim(),
        description: draft.description?.trim() ?? '',
        content: draft.content,
        variables: (draft.variables ?? []) as any,
        category: draft.category?.trim() || 'general',
        // Only the platform's own are defaults, and those are seeded, never
        // created through this route.
        isDefault: false,
      },
    });
  }

  async update(userId: string, id: string, draft: Partial<TemplateDraft>) {
    const t = await this.assertOwn(userId, id);
    return this.prisma.contractTemplate.update({
      where: { id: t.id },
      data: {
        ...(draft.name !== undefined && { name: draft.name.trim() }),
        ...(draft.description !== undefined && { description: draft.description.trim() }),
        ...(draft.content !== undefined && { content: draft.content }),
        ...(draft.variables !== undefined && { variables: draft.variables as any }),
        ...(draft.category !== undefined && { category: draft.category.trim() || 'general' }),
      },
    });
  }

  /**
   * Deleting a template does NOT touch the contracts drafted from it.
   *
   * `Contract.templateId` is nullable and the body was copied at draft time,
   * so a signed agreement keeps its own words. Removing the form does not
   * rewrite anything anyone agreed to.
   */
  async remove(userId: string, id: string) {
    const t = await this.assertOwn(userId, id);
    await this.prisma.contractTemplate.delete({ where: { id: t.id } });
    return { deleted: true };
  }

  private async assertOwn(userId: string, id: string) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('That template does not exist');
    if (t.isDefault) throw new ForbiddenException('Platform templates cannot be changed');

    const orgId = await this.orgOf(userId);
    if (!orgId || t.orgId !== orgId) throw new NotFoundException('That template does not exist');
    return t;
  }

  /**
   * Fill a template in, and say plainly what is still missing.
   *
   * Required variables are checked against the values given, and the error
   * names **all** of them at once rather than the first — a form that reveals
   * one missing field per submit is a form people abandon.
   *
   * Every token in the body is replaced. A token with no value becomes an
   * empty string rather than being left as `{{fee}}` in a contract someone is
   * about to be asked to accept.
   */
  async render(userId: string, id: string, values: Record<string, string | number>) {
    const t = await this.get(userId, id);

    const declared = t.variables ?? [];
    const missing = declared
      .filter((v) => v.required)
      .filter((v) => {
        const given = values?.[v.key];
        return given === undefined || given === null || String(given).trim() === '';
      })
      .map((v) => v.label || v.key);

    if (missing.length) {
      throw new BadRequestException(
        `Still needed: ${missing.join(', ')}`,
      );
    }

    const content = t.content.replace(TOKEN, (_m, key: string) => {
      const v = values?.[key];
      return v === undefined || v === null ? '' : String(v);
    });

    return { content, templateId: t.id };
  }

  /**
   * Counted when a contract is actually drafted from it, not when it is opened.
   *
   * The number is what orders the list, so it has to mean "this one gets used"
   * rather than "this one gets looked at".
   */
  async countUse(id: string) {
    await this.prisma.contractTemplate
      .update({ where: { id }, data: { usageCount: { increment: 1 } } })
      .catch(() => {
        // A deleted template must never fail the contract that used it. The
        // contract's own copy of the body is what matters.
      });
  }
}
