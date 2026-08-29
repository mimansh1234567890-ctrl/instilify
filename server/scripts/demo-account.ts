/**
 * One coherent demo account, so screens can be checked against real records.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * An empty account makes every list render its empty state, so a sweep of
 * every route proves only that screens open. The bugs live one record in:
 * `/contacts` threw on `c.value.replace` the moment a contact existed,
 * `/deal-tracker` threw on `deal.brand.charAt`, and both had passed a
 * whole-app sweep the day before. Creating one real record per entity is what
 * found them, and this makes that repeatable instead of a sequence of curl
 * commands somebody has to remember.
 *
 * ── What "coherent" means here ─────────────────────────────────────────
 *
 * The numbers reference each other. The deal is worth the same as the
 * campaign's escrow, the milestone is the half of it that is deliverable
 * first, and the invoice is what the creator bills for that milestone. A
 * dashboard reading ₹50,000 while the deal list reads ₹1,500 is the failure
 * this is built to make visible, so nothing here invents a second number for
 * the same thing.
 *
 * Money moves through `seedFundedEscrow`, which writes the ledger postings the
 * payment webhook would write. A row that says FUNDED without them is a state
 * the application cannot produce, and it has already put the development
 * ledger ₹5,19,000 in the red once.
 *
 * ── What it is not ─────────────────────────────────────────────────────
 *
 * It is not a payment path. There are no Cashfree credentials here, so no
 * script can produce a real charge; what this guarantees is that the books
 * afterwards say what they would say if a brand really had paid.
 *
 * Accounts use `@demo.instilify.test`, a reserved domain, and are named so
 * that nobody mistakes them for a real brand — see demoBrands.test.ts.
 *
 *   npm run demo:seed        # create or refresh
 *   npm run demo:seed -- --clean   # remove everything it made
 */

/* The Nest app loads .env through ConfigModule; a standalone script does not,
   so Prisma would start with no DATABASE_URL and fail on the first query. */
import 'dotenv/config';

import { PrismaClient, UserRole, AuthProvider, CampaignStatus, MilestoneStatus, InvoiceStatus } from '@prisma/client';
import { hash as bcryptHash } from '@node-rs/bcrypt';

import { seedFundedEscrow } from './seed-escrow';

const prisma = new PrismaClient();

/** Everything is in paise, like every amount on the wire. */
const DEAL_VALUE = 150_000n;            // ₹1,500
const PLATFORM_FEE = 7_500n;            // 5%, the configured default
const CREATOR_AMOUNT = DEAL_VALUE - PLATFORM_FEE;
/** The first milestone is half the deal, so the two figures visibly relate. */
const MILESTONE_AMOUNT = DEAL_VALUE / 2n;

const CREATOR_EMAIL = 'creator@demo.instilify.test';
const BRAND_EMAIL = 'brand@demo.instilify.test';
const PASSWORD = 'demopassword123';

/** Stable across runs, so re-seeding updates rather than duplicates. */
const CAMPAIGN_TITLE = 'Autumn kit launch';
const FUNDING_KEY = 'demo-account-autumn-kit';

async function clean() {
  const users = await prisma.user.findMany({
    where: { email: { in: [CREATOR_EMAIL, BRAND_EMAIL] } },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  if (ids.length === 0) {
    console.log('  nothing to clean');
    return;
  }

  /* Order matters: postings reference escrows, escrows reference campaigns. */
  const campaigns = await prisma.campaign.findMany({
    where: { brandId: { in: ids } },
    select: { id: true },
  });
  const campaignIds = campaigns.map((c) => c.id);

  /* Postings reference an escrow by refType/refId, not by relation, so they
     have to be found through the escrows first — and their entries go with
     them, or the ledger keeps half a transaction. */
  const escrows = await prisma.escrow.findMany({
    where: { campaignId: { in: campaignIds } },
    select: { id: true },
  });
  const postings = await prisma.ledgerPosting.findMany({
    where: { refType: 'escrow', refId: { in: escrows.map((e) => e.id) } },
    select: { id: true },
  });
  const postingIds = postings.map((p) => p.id);
  await prisma.ledgerEntry.deleteMany({ where: { postingId: { in: postingIds } } });
  await prisma.ledgerPosting.deleteMany({ where: { id: { in: postingIds } } });
  await prisma.milestoneDeliverable.deleteMany({ where: { milestone: { campaignId: { in: campaignIds } } } });
  await prisma.milestone.deleteMany({ where: { campaignId: { in: campaignIds } } });
  await prisma.escrow.deleteMany({ where: { campaignId: { in: campaignIds } } });
  await prisma.campaignApplication.deleteMany({ where: { campaignId: { in: campaignIds } } });
  await prisma.invoice.deleteMany({ where: { OR: [{ fromUserId: { in: ids } }, { toUserId: { in: ids } }] } });
  await prisma.crmDeal.deleteMany({ where: { ownerId: { in: ids } } });
  await prisma.crmContact.deleteMany({ where: { ownerId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.calendarEvent.deleteMany({ where: { userId: { in: ids } } });
  await prisma.campaign.deleteMany({ where: { id: { in: campaignIds } } });
  await prisma.creatorProfile.deleteMany({ where: { userId: { in: ids } } });
  await prisma.brandProfile.deleteMany({ where: { userId: { in: ids } } });
  /* Transactions before wallets, or `Transaction_walletId_fkey` blocks the
     delete and the run dies at this line with campaigns and profiles already
     gone — a half-cleaned database and no sign of which half.

     It never showed until the demo account actually had a transaction, which
     it did not until an escrow was released against it. That is the shape of
     the whole class: an empty account makes every path look fine. */
  await prisma.transaction.deleteMany({ where: { userId: { in: ids } } });
  await prisma.wallet.deleteMany({ where: { userId: { in: ids } } });
  /* Uploads, for the same reason and found the same way: the demo account had
     no file until one was attached to a deliverable, and then this line's
     absence stopped the whole teardown at `File_userId_fkey`. */
  await prisma.file.deleteMany({ where: { userId: { in: ids } } });
  /* Referrals next, found by the message this function now prints: a code is
     minted the first time the demo creator opens the referral screen, so it
     only exists once somebody has actually used the demo. Both sides of a
     referral point at a user, so the join goes before the codes. */
  await prisma.referral.deleteMany({
    where: { OR: [{ referrerId: { in: ids } }, { referredId: { in: ids } }] },
  });
  await prisma.referralCode.deleteMany({ where: { userId: { in: ids } } });

  /*
   * The demo accounts' ledger accounts, and every posting that touched them.
   *
   * `LedgerAccount.userId` is optional and the relation declares no delete
   * behaviour, so deleting the user takes Prisma's default for a nullable
   * foreign key: SetNull. That does not remove a creator's ledger accounts —
   * it turns them into platform accounts, which is what `@@unique([type,
   * userId, currency])` then refused, and why `user.deleteMany` died here with
   * a constraint error rather than quietly rewriting the ledger's ownership.
   *
   * Whole postings, both sides, never one leg. The block above already did
   * this for postings tagged refType 'escrow'; a release also writes payout and
   * fee postings, which it did not reach — and deleting the entries in one
   * account while leaving their counterparts would leave the ledger
   * permanently unbalanced for accounts that have nothing to do with the demo.
   */
  const demoAccounts = await prisma.ledgerAccount.findMany({
    where: { userId: { in: ids } },
    select: { id: true },
  });
  if (demoAccounts.length) {
    const accountIds = demoAccounts.map((a) => a.id);
    const touched = await prisma.ledgerEntry.findMany({
      where: { accountId: { in: accountIds } },
      select: { postingId: true },
      distinct: ['postingId'],
    });
    const touchedPostings = touched.map((e) => e.postingId);
    if (touchedPostings.length) {
      await prisma.ledgerEntry.deleteMany({ where: { postingId: { in: touchedPostings } } });
      await prisma.ledgerPosting.deleteMany({ where: { id: { in: touchedPostings } } });
    }
    await prisma.ledgerAccount.deleteMany({ where: { id: { in: accountIds } } });
  }
  /**
   * The last delete, and the one that reports what this list is missing.
   *
   * Thirty-five models hold a required, non-cascading foreign key to `User`, and
   * this function names the ones the demo account has happened to touch so far.
   * Every time the schema grows a new one, the run dies here on a raw P2003 —
   * `File_userId_fkey` today, having been `Transaction_walletId_fkey` before
   * that — with half the database already cleaned and nothing saying which half
   * or what to add.
   *
   * The list still has to be maintained by hand. What this does is make the
   * next omission cost one line of reading instead of an afternoon.
   */
  try {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  } catch (err) {
    const constraint = (err as { meta?: { constraint?: string } })?.meta?.constraint;
    if (!constraint) throw err;
    const table = String(constraint).split('_')[0];
    throw new Error(
      `Could not remove the demo users: ${constraint} still points at them.\n` +
        `  Add a delete for ${table} to clean() in this file, above the user delete.\n` +
        `  Everything listed before that point has already been removed, so re-running is safe.`,
    );
  }

  console.log(`  removed ${ids.length} demo account(s) and everything they owned`);
}

async function main() {
  if (process.argv.includes('--clean')) {
    await clean();
    return;
  }

  // Re-seeding from scratch keeps the dataset deterministic: the same values
  // every time, rather than a pile that grows with each run.
  await clean();

  const passwordHash = await bcryptHash(PASSWORD, 12);

  const creator = await prisma.user.create({
    data: {
      email: CREATOR_EMAIL,
      passwordHash,
      name: 'Demo Creator',
      handle: 'democreator',
      bio: 'Fitness and lifestyle, Mumbai.',
      role: UserRole.CREATOR,
      provider: AuthProvider.EMAIL,
      verified: true,
      creatorProfile: {
        create: {
          niche: 'Fitness',
          category: 'Video',
          platforms: ['INSTAGRAM', 'YOUTUBE'],
          locationCity: 'Mumbai',
          locationCountry: 'India',
          // Left at their defaults on purpose: followers and engagement come
          // from connected accounts, and nothing here connects one.
        },
      },
    },
  });

  const brand = await prisma.user.create({
    data: {
      email: BRAND_EMAIL,
      passwordHash,
      name: 'Demo Brand',
      handle: 'demobrand',
      bio: 'Sportswear, working with creators across India.',
      role: UserRole.BRAND,
      provider: AuthProvider.EMAIL,
      verified: true,
      brandProfile: {
        create: {
          companyName: 'Northwind Sportswear Pvt Ltd',
          industry: 'Sportswear',
          website: 'https://example.com',
          description: 'Performance kit, made for Indian conditions.',
        },
      },
    },
  });

  const campaign = await prisma.campaign.create({
    data: {
      brandId: brand.id,
      title: CAMPAIGN_TITLE,
      description: 'Two reels showing the autumn training kit in use.',
      niche: 'Fitness',
      platforms: ['INSTAGRAM'],
      status: CampaignStatus.ACTIVE,
      budgetTotal: DEAL_VALUE,
      maxCreators: 1,
    },
  });

  const application = await prisma.campaignApplication.create({
    data: {
      campaignId: campaign.id,
      creatorId: creator.id,
      pitch: 'I shoot fitness content in Mumbai and can deliver two reels in a week.',
      proposedRate: DEAL_VALUE,
      status: 'ACCEPTED',
      agreedAmount: DEAL_VALUE,
    },
  });

  /*
   * The offer the brand made, and the creator accepted.
   *
   * The application was written straight to ACCEPTED with no `Offer` behind
   * it, so the demo had a deal that never had a price proposed — and
   * `/proposals`, which reads real offers, came back empty. The screen falls
   * back to three invented deals when the list is empty, so the missing row
   * here was what put Nike and GymShark in front of anyone opening the demo.
   *
   * Accepted rather than pending, to match the application it belongs to. A
   * demo that contradicts itself is worse than a thin one.
   */
  await prisma.offer.create({
    data: {
      applicationId: application.id,
      proposedById: brand.id,
      amount: DEAL_VALUE,
      deliverables: 'Two reels, delivered within a week of the brief.',
      message: 'Happy to go ahead at this price.',
      usageRights: 'Organic use on the brand’s own channels for six months.',
      revisionLimit: 2,
      status: 'ACCEPTED',
      respondedAt: new Date(),
    },
  });

  /* The escrow and its ledger postings together — a FUNDED row without them
     is a state the application cannot reach. */
  const escrow = await seedFundedEscrow(prisma, {
    campaignId: campaign.id,
    brandId: brand.id,
    creatorId: creator.id,
    amount: DEAL_VALUE,
    platformFee: PLATFORM_FEE,
    creatorAmount: CREATOR_AMOUNT,
    fundingKey: FUNDING_KEY,
  });

  const milestone = await prisma.milestone.create({
    data: {
      campaignId: campaign.id,
      creatorId: creator.id,
      title: 'First reel',
      description: 'Reel one of two, kit shown in use.',
      amount: MILESTONE_AMOUNT,
      status: MilestoneStatus.IN_PROGRESS,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  /* The CRM mirrors the same relationship: the deal is worth the campaign's
     escrow, and the contact is the brand behind it. */
  const contact = await prisma.crmContact.create({
    data: {
      ownerId: creator.id,
      name: 'Priya Menon',
      email: 'priya@example.com',
      phone: '+919000000000',
      company: 'Northwind Sportswear',
      title: 'Marketing Lead',
      stage: 'NEGOTIATION',
      source: 'campaign',
      tags: ['sportswear', 'repeat'],
    },
  });

  await prisma.crmDeal.create({
    data: {
      ownerId: creator.id,
      contactId: contact.id,
      campaignId: campaign.id,
      title: CAMPAIGN_TITLE,
      value: DEAL_VALUE,
      stage: 'negotiation',
      probability: 60,
      closeDate: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000),
    },
  });

  await prisma.invoice.create({
    data: {
      number: 'INV-DEMO-0001',
      fromUserId: creator.id,
      toUserId: brand.id,
      campaignId: campaign.id,
      status: InvoiceStatus.SENT,
      subtotal: MILESTONE_AMOUNT,
      taxRate: 18,
      taxAmount: (MILESTONE_AMOUNT * 18n) / 100n,
      total: MILESTONE_AMOUNT + (MILESTONE_AMOUNT * 18n) / 100n,
      lineItems: [{ description: 'First reel', qty: 1, rate: Number(MILESTONE_AMOUNT) }],
    },
  });

  await prisma.calendarEvent.create({
    data: {
      userId: creator.id,
      title: 'Shoot day — autumn kit',
      startTime: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    },
  });

  /**
   * `--many` adds enough rows to exercise the MANY column of the state matrix.
   *
   * One record proves a screen reads its fields; several prove it sorts,
   * filters, wraps and totals them. The invoice screen's Paid/Pending split
   * and the deal tracker's stage filters cannot be wrong with a single row,
   * because every filter either shows it or does not.
   *
   * The figures still refer to real work: each extra deal is a stage the
   * pipeline can be in, and each extra invoice is a state an invoice reaches.
   */
  if (process.argv.includes('--many')) {
    const stages = ['prospect', 'proposal', 'won', 'lost'] as const;
    for (const [i, stage] of stages.entries()) {
      await prisma.crmDeal.create({
        data: {
          ownerId: creator.id,
          contactId: contact.id,
          title: `${CAMPAIGN_TITLE} — phase ${i + 2}`,
          value: DEAL_VALUE * BigInt(i + 2),
          stage,
          probability: 20 * (i + 1),
        },
      });
      await prisma.crmContact.create({
        data: {
          ownerId: creator.id,
          name: ['Arjun Rao', 'Meera Shah', 'Kabir Anand', 'Sana Qureshi'][i],
          email: `contact${i + 2}@example.com`,
          company: ['Northwind Sportswear', 'Lumen Devices', 'Trailhead', 'Verve Beauty'][i],
          title: 'Marketing',
          stage: ['LEAD', 'CONTACTED', 'CONTRACTED', 'LOST'][i],
          source: 'manual',
          // Half have been contacted, so "Never contacted" is not all or nothing.
          lastContacted: i % 2 === 0 ? new Date(Date.now() - (i + 1) * 86400000) : null,
        },
      });
    }

    for (const [i, status] of [InvoiceStatus.PAID, InvoiceStatus.DRAFT, InvoiceStatus.OVERDUE].entries()) {
      const subtotal = MILESTONE_AMOUNT * BigInt(i + 2);
      await prisma.invoice.create({
        data: {
          number: `INV-DEMO-000${i + 2}`,
          fromUserId: creator.id,
          toUserId: brand.id,
          campaignId: campaign.id,
          status,
          subtotal,
          taxRate: 18,
          taxAmount: (subtotal * 18n) / 100n,
          total: subtotal + (subtotal * 18n) / 100n,
          paidAt: status === InvoiceStatus.PAID ? new Date() : null,
          /* An overdue invoice needs a due date in the past. Every one of these
             got `now + (i+1) weeks`, so the row marked OVERDUE carried a due
             date three weeks in the future and the screen rendered "Overdue"
             beside "Due 16 Sept" on the 26th of August. */
          dueDate:
            status === InvoiceStatus.OVERDUE
              ? new Date(Date.now() - 9 * 86400000)
              : new Date(Date.now() + (i + 1) * 7 * 86400000),
          lineItems: [{ description: `Reel ${i + 2}`, qty: 1, rate: Number(subtotal) }],
        },
      });
    }

    for (const [i, status] of [MilestoneStatus.SUBMITTED, MilestoneStatus.APPROVED, MilestoneStatus.PENDING].entries()) {
      await prisma.milestone.create({
        data: {
          campaignId: campaign.id,
          creatorId: creator.id,
          title: `Reel ${i + 2}`,
          description: `Reel ${i + 2} of the autumn set.`,
          amount: MILESTONE_AMOUNT,
          status,
          dueDate: new Date(Date.now() + (i + 2) * 7 * 86400000),
          submittedAt: status === MilestoneStatus.SUBMITTED ? new Date() : null,
        },
      });
    }
  }

  await prisma.notification.create({
    data: {
      userId: creator.id,
      type: 'CAMPAIGN',
      title: 'Application accepted',
      body: `${CAMPAIGN_TITLE} — the brand accepted your application.`,
    },
  });

  const rupees = (paise: bigint) => `₹${(Number(paise) / 100).toLocaleString('en-IN')}`;
  console.log(`
  Demo account seeded, one coherent set:

    creator   ${CREATOR_EMAIL}  /  ${PASSWORD}
    brand     ${BRAND_EMAIL}  /  ${PASSWORD}

    campaign  ${CAMPAIGN_TITLE}      budget    ${rupees(DEAL_VALUE)}
    escrow    ${escrow.id.slice(0, 8)}          funded    ${rupees(DEAL_VALUE)}  (fee ${rupees(PLATFORM_FEE)})
    milestone ${milestone.title}             worth     ${rupees(MILESTONE_AMOUNT)}
    deal      ${CAMPAIGN_TITLE}      value     ${rupees(DEAL_VALUE)}
    invoice   INV-DEMO-0001         total     ${rupees(MILESTONE_AMOUNT + (MILESTONE_AMOUNT * 18n) / 100n)}

  Every figure above refers to the same piece of work. If a screen shows a
  different one for it, that screen is wrong.
`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
