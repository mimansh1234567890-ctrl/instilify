import { ForbiddenException } from '@nestjs/common';

import { AgencyService } from '../agency.service';

/**
 * Who in an organisation may see its money.
 *
 * ── The defect ─────────────────────────────────────────────────────────
 *
 * The four `/agency` routes were guarded by `JwtAuthGuard` and scoped by
 * `req.user.orgId`, which made belonging to an organisation the entire check.
 * A brand invites a freelancer as a `viewer` to help write briefs; that person
 * could open `/agency/billing` and read every invoice anybody in the
 * organisation had raised or received — who it went to, for how much, what was
 * still outstanding — plus committed and spent budget on the dashboard and the
 * budget behind each client.
 *
 * `OrgMember.role` had five names, `org-roles.ts` had a working rank ordering,
 * and both were consulted only when managing members. Nothing about money asked
 * who was looking.
 *
 * ── What is asserted ──────────────────────────────────────────────────
 *
 * The boundary, in both directions. A test that only proved a viewer is refused
 * would pass just as well against a service that refused everybody, which is
 * why every case below has its opposite next to it.
 */
describe('agency financials are scoped by org role', () => {
  const ORG = 'org-1';
  const USER = 'user-1';

  /** A prisma double whose only interesting input is the caller's org role. */
  function mockPrisma(role: string | null) {
    return {
      orgMember: {
        findUnique: jest.fn().mockResolvedValue(role === null ? null : { role }),
        findMany: jest.fn().mockResolvedValue([{ userId: USER }]),
      },
      campaign: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { budgetTotal: 900_000n, budgetSpent: 250_000n },
          _count: 3,
        }),
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([
          {
            brandId: 'brand-1',
            status: 'ACTIVE',
            budgetTotal: 900_000n,
            brand: {
              id: 'brand-1', name: 'Ambrosia Foods', handle: 'ambrosia', avatarUrl: null,
              brandProfile: { companyName: 'Ambrosia Foods Pvt Ltd', industry: 'FMCG' },
            },
          },
        ]),
      },
      representation: { count: jest.fn().mockResolvedValue(0) },
      milestoneDeliverable: { count: jest.fn().mockResolvedValue(1) },
      invoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'inv-1', number: 'INV-001', status: 'SENT', total: 150_000n, currency: 'INR',
            dueDate: null, paidAt: null, createdAt: new Date(),
            fromUserId: USER, toUserId: 'brand-1',
            fromUser: { id: USER, name: 'Agency' }, toUser: { id: 'brand-1', name: 'Ambrosia' },
          },
        ]),
      },
    } as any;
  }

  const serviceFor = (role: string | null) => new AgencyService(mockPrisma(role));

  describe('billing is refused outright below admin', () => {
    it.each(['viewer', 'member', 'manager'])('refuses a %s', async (role) => {
      await expect(serviceFor(role).getBilling(ORG, USER)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it.each(['admin', 'owner'])('allows an %s', async (role) => {
      const billing = await serviceFor(role).getBilling(ORG, USER);
      expect(billing.totalBilled).toBe('150000');
      expect(billing.invoices).toHaveLength(1);
    });

    it('refuses somebody with no membership row at all', async () => {
      // `User.orgId` pointing at an organisation with no `OrgMember` row is
      // drift, not membership, and drift must not read as permission.
      await expect(serviceFor(null).getBilling(ORG, USER)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('refuses a role string nobody recognises', async () => {
      // `OrgMember.role` is a plain String column, so a typo or a value from an
      // older version can reach here. It must rank lowest, never highest.
      await expect(serviceFor('superuser').getBilling(ORG, USER)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('the dashboard keeps the work and drops the money', () => {
    it('nulls the budgets for a viewer but still answers', async () => {
      const { overview, financialsVisible } = await serviceFor('viewer').getDashboard(ORG, USER);

      expect(financialsVisible).toBe(false);
      expect(overview.budgetCommitted).toBeNull();
      expect(overview.budgetSpent).toBeNull();

      // The operational half is what the person was invited for, and it is
      // still there. Refusing the whole page to hide two figures would make
      // the organisation unusable for everyone below admin.
      expect(overview.campaignsTotal).toBe(3);
      expect(overview.campaignsLive).toBe(2);
      expect(overview.deliverablesAwaitingReview).toBe(1);
    });

    it('gives an owner the same figures it always did', async () => {
      const { overview, financialsVisible } = await serviceFor('owner').getDashboard(ORG, USER);

      expect(financialsVisible).toBe(true);
      expect(overview.budgetCommitted).toBe('900000');
      expect(overview.budgetSpent).toBe('250000');
      expect(overview.campaignsTotal).toBe(3);
    });
  });

  describe('clients keep their names and lose their numbers', () => {
    it('nulls the committed budget for a member', async () => {
      const [client] = await serviceFor('member').getClients(ORG, USER);

      // Who the clients are and how busy they are is the work; what each is
      // worth is the organisation's commercial position.
      expect(client.name).toBe('Ambrosia Foods');
      expect(client.campaignsLive).toBe(1);
      expect(client.budgetCommitted).toBeNull();
    });

    it('gives an admin the committed budget', async () => {
      const [client] = await serviceFor('admin').getClients(ORG, USER);
      expect(client.budgetCommitted).toBe('900000');
    });
  });

  describe('the roster is open to the whole organisation', () => {
    it('does not ask the viewer their rank', async () => {
      // There is no money in a roster. Gating it would be security theatre
      // that costs a member the list of creators they work with every day.
      const prisma = mockPrisma('viewer');
      prisma.representation.findMany = jest.fn().mockResolvedValue([]);

      await expect(new AgencyService(prisma).getRoster(ORG)).resolves.toEqual([]);
      expect(prisma.orgMember.findUnique).not.toHaveBeenCalled();
    });
  });
});
