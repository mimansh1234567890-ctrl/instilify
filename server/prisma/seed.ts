/* Standalone scripts do not get Nest's ConfigModule, so nothing has read .env
   by the time `assertSeedable` looks for DATABASE_URL. `npm run db:seed` failed
   with "DATABASE_URL is not set" on a machine where the variable was sitting in
   .env the whole time — the guard below was reading an empty string, not a
   production URL. scripts/demo-account.ts loads it the same way. */
import 'dotenv/config';
/* The two services below are `@Injectable()`, so their decorators need the
   metadata polyfill Nest normally installs at bootstrap. */
import 'reflect-metadata';

import {
  PrismaClient,
  UserRole,
  AuthProvider,
  CampaignStatus,
  NotificationType,
  ContentPlatform,
  OfferStatus,
  ContractStatus,
  InvoiceStatus,
  DisputeStatus
} from '@prisma/client';
import { BADGE_CATALOGUE } from '../src/gamification/badge-catalogue';
import { GamificationService } from '../src/gamification/gamification.service';
import { ReputationService } from '../src/reviews/reputation.service';
import type { PrismaService } from '../src/common/prisma.service';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/**
 * Refuses to seed anything that is not obviously a local development database.
 */
function assertSeedable(): void {
  const url = process.env.DATABASE_URL ?? '';
  if (!url) throw new Error('DATABASE_URL is not set');
  if (process.env.ALLOW_SEED === '1') return;

  const isLocal = /@(localhost|127\.0\.0\.1|postgres|host\.docker\.internal)[:/]/.test(url);
  const looksLikeTestDb = /instilify_e2e|_test\b/.test(url);
  if (process.env.NODE_ENV === 'production' || (!isLocal && !looksLikeTestDb)) {
    throw new Error(
      'Refusing to seed: DATABASE_URL does not look like a local development database. ' +
        'This script creates accounts with a known password. Set ALLOW_SEED=1 to override deliberately.',
    );
  }
}

async function main() {
  assertSeedable();
  console.log('🌱 Seeding Instilify database (Comprehensive)...');

  // ── Demo Users ──
  const password = await bcrypt.hash('password123', 12);

  /* Was 'Nike Marketing' / @nike_team, with companyName 'Nike Inc.', nike.com
     and "Just Do It." below — on a `verified: true` account, on a platform
     where brand accounts hire creators and move money. Seed data reaches
     whatever database it is pointed at, and a verified account impersonating a
     real company is not something to leave one command away from staging.
     Fictional, and obviously so.

     Held in one object and used for BOTH halves of the upsert, because the
     rename above could not take effect otherwise: `update: {}` means "if the
     row exists, change nothing", so every database seeded before the rename
     kept "Nike Marketing" no matter how many times the corrected seed ran.
     Found by rendering the Campaigns tab, which was still showing it. */
  const brandIdentity = {
    name: 'Northwind Sportswear',
    handle: 'northwind_team',
    bio: 'Sportswear brand working with creators across India',
  };

  const brand = await prisma.user.upsert({
    where: { email: 'brand@instilify.com' },
    update: { ...brandIdentity, verified: false },
    create: {
      email: 'brand@instilify.com',
      passwordHash: password,
      ...brandIdentity,
      role: UserRole.BRAND,
      provider: AuthProvider.EMAIL,
      verified: false,
    },
  });

  /* Same reason as the user above: this is where 'Nike Inc.' and nike.com
     lived, and an `update: {}` would have left them there. */
  const brandCompany = {
    companyName: 'Northwind Sportswear Pvt Ltd',
    industry: 'Sportswear',
    website: 'https://example.com',
    description: 'Performance kit, made for Indian conditions.',
  };

  await prisma.brandProfile.upsert({
    where: { userId: brand.id },
    update: brandCompany,
    create: { userId: brand.id, ...brandCompany },
  });

  const staff = await prisma.user.upsert({
    where: { email: 'staff@instilify.com' },
    update: { verified: false },
    create: {
      email: 'staff@instilify.com',
      passwordHash: password,
      name: 'Instilify Staff',
      handle: 'instilify_admin',
      bio: 'Platform Staff',
      role: UserRole.ADMIN,
      provider: AuthProvider.EMAIL,
      verified: false,
    },
  });

  const creators = [];
  const creatorsData = [
    { email: 'sarah@instilify.com', name: 'Sarah Chen', handle: 'sarahcreates', niche: 'Lifestyle', followers: 2400000, engagement: 4.8, rate: 250000, provider: AuthProvider.EMAIL },
    { email: 'alex@instilify.com', name: 'Alex Rivera', handle: 'alexrivera', niche: 'Tech', followers: 890000, engagement: 6.2, rate: 120000, provider: AuthProvider.GOOGLE },
    { email: 'priya@instilify.com', name: 'Priya Sharma', handle: 'priyastyle', niche: 'Fashion', followers: 1800000, engagement: 5.1, rate: 300000, provider: AuthProvider.EMAIL },
    { email: 'marcus@instilify.com', name: 'Marcus Johnson', handle: 'marcusfits', niche: 'Fitness', followers: 560000, engagement: 7.8, rate: 80000, provider: AuthProvider.GOOGLE },
    { email: 'yuki@instilify.com', name: 'Yuki Tanaka', handle: 'yukieats', niche: 'Food', followers: 1200000, engagement: 5.5, rate: 180000, provider: AuthProvider.EMAIL },
    { email: 'david@instilify.com', name: 'David Kim', handle: 'davidfilms', niche: 'Film', followers: 3100000, engagement: 3.9, rate: 500000, provider: AuthProvider.GOOGLE },
  ];

  for (const c of creatorsData) {
    /* `verified` was `c.followers > 1000000`, which made the tick on a discover
       card mean "claims over a million followers" — an endorsement of the two
       self-reported numbers printed directly beneath it. The server writes this
       column in exactly one place: signing up with Google, which records that
       Google confirmed the email address. Seeding it from a follower count made
       the seed a second, contradictory writer, and app/discover.tsx labels the
       tick "Email confirmed at sign-up" on the strength of the first one.

       So the demo accounts carry the provider that would actually have set it.
       The fiction stays fiction, but the flag now means the one thing it means
       everywhere else. Google accounts get no password hash, because the real
       sign-up path never sets one. */
    const viaGoogle = c.provider === AuthProvider.GOOGLE;
    const user = await prisma.user.upsert({
      where: { email: c.email },
      /* `update: {}` would leave every database seeded before this change
         holding the old flag — the same trap the brand rename hit above. */
      update: { provider: c.provider, verified: viaGoogle, passwordHash: viaGoogle ? null : password },
      create: {
        email: c.email,
        passwordHash: viaGoogle ? null : password,
        name: c.name,
        handle: c.handle,
        bio: `${c.niche} creator on Instilify ✨`,
        role: UserRole.CREATOR,
        provider: c.provider,
        verified: viaGoogle,
      },
    });

    await prisma.creatorProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        niche: c.niche,
        category: 'Video',
        totalFollowers: c.followers,
        avgEngagement: c.engagement,
        ratePerPost: c.rate,
        platforms: [ContentPlatform.INSTAGRAM, ContentPlatform.TIKTOK, ContentPlatform.YOUTUBE],
        locationCountry: 'India',
        locationCity: 'Mumbai',
      },
    });

    creators.push(user);
  }

  // ── Badges ──
  /* Criteria keys are typed against the service's stat keys — see
     src/gamification/badge-catalogue.ts for why that matters. */
  for (const b of BADGE_CATALOGUE) {
    await prisma.badge.upsert({
      where: { name: b.name },
      update: { description: b.description, category: b.category, criteria: b.criteria },
      create: b,
    });
  }

  /* The catalogue is the only source of badges. Two once lived nowhere else but
     this seed — "Top 1% Creator" and "Verified Talent" — carrying no criteria
     at all, which meant `checkAndAward` skipped them forever and the only way
     to hold one was for the seed to hand it over. Pruning stops a database
     seeded before this change from keeping credentials the product has no way
     to award, and it is narrow by construction: a badge in the catalogue is
     never touched. */
  const catalogued = BADGE_CATALOGUE.map((b) => b.name);
  const stale = await prisma.badge.findMany({
    where: { name: { notIn: catalogued } },
    select: { id: true, name: true },
  });
  if (stale.length) {
    const ids = stale.map((b) => b.id);
    /* UserBadge declares no cascade, so the grants have to go first. */
    const grants = await prisma.userBadge.deleteMany({ where: { badgeId: { in: ids } } });
    await prisma.badge.deleteMany({ where: { id: { in: ids } } });
    console.log(`   Pruned ${stale.length} uncatalogued badge(s), ${grants.count} grant(s): ${stale.map((b) => b.name).join(', ')}`);
  }


  // ── Demo Campaigns ──
  const campaigns = [
    { title: 'Summer Vibes Collection', status: CampaignStatus.ACTIVE, budget: 1500000, niche: 'Lifestyle' },
    { title: 'Tech Unboxing Series', status: CampaignStatus.ACTIVE, budget: 2800000, niche: 'Tech' },
    { title: 'Fitness Challenge 2026', status: CampaignStatus.REVIEW, budget: 1250000, niche: 'Fitness' },
    { title: 'Beauty Essentials Launch', status: CampaignStatus.DRAFT, budget: 3500000, niche: 'Fashion' },
    { title: 'Sustainable Fashion Week', status: CampaignStatus.COMPLETED, budget: 1800000, niche: 'Fashion' },
  ];

  for (const c of campaigns) {
    /* `create`, unconditionally, in a script whose whole point is to be safe to
       re-run: every seed added five more campaigns, each with three milestones,
       applications, offers, contracts, calendar events, reviews, a conversation
       and messages. A database seeded six times held twenty-nine campaigns and
       six copies of every deal, which is what the home screen was counting.

       There is no unique constraint on (brandId, title) to upsert against, and
       adding one is a migration this does not need — a brand may legitimately
       run two campaigns of the same name. Skipping what is already there is
       enough to make the seed converge. */
    const existing = await prisma.campaign.findFirst({
      where: { brandId: brand.id, title: c.title },
      select: { id: true },
    });
    if (existing) continue;

    const campaign = await prisma.campaign.create({
      data: {
        brandId: brand.id,
        title: c.title,
        description: `${c.title} — a campaign by Northwind Sportswear`,
        brief: `Create engaging content around ${c.title.toLowerCase()}. Must include brand mentions and product shots.`,
        status: c.status,
        budgetTotal: c.budget,
        maxCreators: 20,
        niche: c.niche,
        platforms: [ContentPlatform.INSTAGRAM, ContentPlatform.TIKTOK],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    // Add milestones
    const ms1 = await prisma.milestone.create({ data: { campaignId: campaign.id, title: 'Content Brief Review', amount: Math.floor(c.budget * 0.2) } });
    const ms2 = await prisma.milestone.create({ data: { campaignId: campaign.id, title: 'First Draft Submission', amount: Math.floor(c.budget * 0.3) } });
    const ms3 = await prisma.milestone.create({ data: { campaignId: campaign.id, title: 'Final Content Delivery', amount: Math.floor(c.budget * 0.5) } });

    // Add applications from creators
    if (c.status !== CampaignStatus.DRAFT) {
      for (let i = 0; i < Math.min(3, creators.length); i++) {
        const creatorId = creators[i].id;
        const app = await prisma.campaignApplication.create({
          data: {
            campaignId: campaign.id,
            creatorId: creatorId,
            status: c.status === CampaignStatus.ACTIVE ? 'ACCEPTED' : 'PENDING',
            pitch: `I'd love to collaborate on ${c.title}!`,
            proposedRate: creatorsData[i].rate,
          },
        });

        // ── Offers & Contracts ──
        if (c.status === CampaignStatus.ACTIVE && i === 0) {
          const offer = await prisma.offer.create({
            data: {
              applicationId: app.id,
              proposedById: brand.id,
              amount: creatorsData[i].rate,
              deliverables: 'Standard collaboration terms.',
              status: OfferStatus.ACCEPTED,
              expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            },
          });

          await prisma.contract.create({
            data: {
              campaignId: campaign.id,
              brandId: brand.id,
              creatorId: creatorId,
              title: `Contract: ${c.title}`,
              content: '## Agreement\nStandard collaboration terms.',
              totalAmount: creatorsData[i].rate,
              currency: 'INR',
              status: ContractStatus.ACTIVE,
              brandSignedAt: new Date(),
              creatorSignedAt: new Date(),
              brandSignature: 'Northwind Sportswear Pvt Ltd',
              creatorSignature: creatorsData[i].name,
            },
          });

          // ── Calendar Event ──
          await prisma.calendarEvent.create({
            data: {
              userId: creatorId,
              campaignId: campaign.id,
              milestoneId: ms2.id,
              title: `Draft Due: ${c.title}`,
              description: 'Submit first draft for review.',
              startTime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            }
          });
        }
      }
    }

    // ── Reviews for Completed ──
    if (c.status === CampaignStatus.COMPLETED) {
      await prisma.review.create({
        data: {
          campaignId: campaign.id,
          reviewerId: brand.id,
          revieweeId: creators[0].id,
          rating: 5,
          comment: 'Amazing work! Super professional and delivered great engagement.',
        }
      });
    }
  }

  // ── Demo Conversations ──
  for (let i = 0; i < 3; i++) {
    /* A conversation has no natural key, so this made a fresh one every run:
       three more threads and nine more messages each time, and the same two
       people ended up with a column of identical duplicate chats in the Chat
       tab. A thread is identified by who is in it — find the one both are
       already members of before making another. */
    const existingConvo = await prisma.conversation.findFirst({
      where: {
        AND: [
          { members: { some: { userId: brand.id } } },
          { members: { some: { userId: creators[i].id } } },
        ],
      },
      select: { id: true },
    });
    if (existingConvo) continue;

    const convo = await prisma.conversation.create({
      data: {
        members: {
          createMany: {
            data: [{ userId: brand.id }, { userId: creators[i].id }],
          },
        },
      },
    });

    await prisma.message.createMany({
      data: [
        { conversationId: convo.id, senderId: creators[i].id, content: `Hey! I loved the brief for the campaign 🔥` },
        { conversationId: convo.id, senderId: brand.id, content: `Thanks! Let me know if you have any questions.` },
        { conversationId: convo.id, senderId: creators[i].id, content: `Sure, I can deliver by Friday! 🎬` },
      ],
    });
  }

  // ── Demo CRM (Brand side) ──
  /* Everything from here down used plain `create`, so a second `db:seed` did
     not merely duplicate rows — it threw. CrmContact carries
     @@unique([ownerId, linkedUserId]) and the run died on P2002 partway
     through, leaving the database half-seeded with no indication which half.
     Each of these now converges on whatever natural key the model has, or on a
     lookup where it has none. */
  const contactFields = {
    name: creatorsData[2].name,
    email: creatorsData[2].email,
    stage: 'negotiating',
    source: 'campaign',
  };
  const contact = await prisma.crmContact.upsert({
    where: { ownerId_linkedUserId: { ownerId: brand.id, linkedUserId: creators[2].id } },
    update: contactFields,
    create: { ownerId: brand.id, linkedUserId: creators[2].id, ...contactFields },
  });

  const DEAL_TITLE = 'Long-term Ambassador Deal';
  const deal =
    (await prisma.crmDeal.findFirst({ where: { ownerId: brand.id, title: DEAL_TITLE } })) ??
    (await prisma.crmDeal.create({
      data: {
        ownerId: brand.id,
        contactId: contact.id,
        title: DEAL_TITLE,
        value: 1500000,
        stage: 'negotiation',
        probability: 70,
      },
    }));

  const ACTIVITY_TITLE = 'Introductory Call';
  if (!(await prisma.crmActivity.findFirst({ where: { dealId: deal.id, title: ACTIVITY_TITLE } }))) {
    await prisma.crmActivity.create({
      data: {
        ownerId: brand.id,
        contactId: contact.id,
        dealId: deal.id,
        type: 'meeting',
        title: ACTIVITY_TITLE,
        description: 'Discussed ambassador terms.',
        completed: true,
        completedAt: new Date(),
      },
    });
  }

  // ── Demo Referrals ──
  const refCode = await prisma.referralCode.upsert({
    where: { code: 'SARAHVIP' },
    update: {},
    create: { userId: creators[0].id, code: 'SARAHVIP' },
  });

  // `referredId` is unique: a person can only be referred once.
  await prisma.referral.upsert({
    where: { referredId: creators[1].id },
    update: {},
    create: {
      codeId: refCode.id,
      referrerId: creators[0].id,
      referredId: creators[1].id,
      status: 'rewarded',
      rewardAmount: 5000,
    },
  });

  // ── Demo Transactions ──
  const walletFor = async (userId: string) =>
    prisma.wallet.upsert({ where: { userId }, create: { userId }, update: {} });

  const brandWallet = await walletFor(brand.id);
  const c0Wallet = await walletFor(creators[0].id);
  const c1Wallet = await walletFor(creators[1].id);
  const c2Wallet = await walletFor(creators[2].id);

  /* `createMany` again, so every run added another five rows to the same four
     wallets and the demo transaction list grew without bound.

     Worth saying plainly: these rows are written straight to the Transaction
     table with no matching ledger postings, so on these seed accounts the
     transaction list and the double-entry ledger describe different histories.
     That is a property of this seed, not something introduced here — the demo
     account script (scripts/demo-account.ts) goes through seedFundedEscrow and
     does post to the ledger. Left as it is rather than quietly rewritten:
     changing what money a seed fabricates is not a formatting decision. */
  const demoTransactions = [
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -250000, netAmount: -250000, description: 'Escrow funded — Summer Vibes' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 237500, netAmount: 237500, description: 'Payment — Summer Vibes milestone 1' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'PLATFORM_FEE', status: 'COMPLETED', amount: -12500, netAmount: -12500, description: 'Platform fee (5%)' },
      { userId: creators[1].id, walletId: c1Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 180000, netAmount: 180000, description: 'Payment — Tech Unboxing milestone 1' },
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -280000, netAmount: -280000, description: 'Escrow funded — Tech Unboxing' },
  ] as const;

  for (const t of demoTransactions) {
    const already = await prisma.transaction.findFirst({
      where: { userId: t.userId, description: t.description },
      select: { id: true },
    });
    if (!already) await prisma.transaction.create({ data: t as any });
  }

  // ── Invoices ──
  // `number` is unique, which is what P2002'd the second run.
  await prisma.invoice.upsert({
    where: { number: 'INV-2026-0001' },
    update: {},
    create: {
      number: 'INV-2026-0001',
      fromUserId: creators[0].id,
      toUserId: brand.id,
      subtotal: 250000,
      total: 250000,
      currency: 'INR',
      status: InvoiceStatus.PAID,
      pdfUrl: 'https://example.com/invoice1.pdf',
      dueDate: new Date(),
    },
  });

  // ── Demo Notifications ──
  const demoNotifications = [
      { userId: creators[0].id, type: NotificationType.PAYMENT, title: 'Escrow Released', body: 'Northwind campaign — ₹2,375 has been credited to your wallet.' },
      { userId: creators[0].id, type: NotificationType.CAMPAIGN, title: 'Milestone Completed', body: 'Summer Vibes — First Draft approved!' },
      { userId: brand.id, type: NotificationType.APPLICATION, title: 'New Application', body: 'Sarah Chen applied to Summer Vibes campaign.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'AI Match Found', body: '5 new creators match your Fitness Challenge criteria.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'Profile Verified', body: 'Your brand identity verification is approved ✅' },
  ];

  for (const n of demoNotifications) {
    const already = await prisma.notification.findFirst({
      where: { userId: n.userId, title: n.title },
      select: { id: true },
    });
    if (!already) await prisma.notification.create({ data: n });
  }

  /* Badges and trust scores are EARNED here, never handed out. This seed used
     to grant "Top 1% Creator — achieved top 1% engagement" to an account with
     no completed campaigns, and to write a random trustScore between 75 and 99
     before a single review existed. Both were credentials nobody had done
     anything for, and both were displayed to users as fact.

     Running the real services instead means the demo database can only show
     what the seeded history actually justifies, and that it keeps following the
     criteria if those ever change. `refresh` writes no score when there is
     nothing to score, and `checkAndAward` skips any badge whose criteria are
     unmet, so a creator with no history correctly ends up with none. */
  const reputation = new ReputationService(prisma as unknown as PrismaService);
  const gamification = new GamificationService(prisma as unknown as PrismaService, reputation);

  /* Reset before recomputing, scoped to the accounts this file creates.
     `refresh` deliberately writes no score when there is nothing to score, so a
     number left behind by an earlier seed would survive and then be read as
     earned; `checkAndAward` only ever inserts, so a badge granted on the
     strength of that stale number would survive with it. Resetting first is
     what makes running this seed twice mean the same thing as running it
     once. */
  const creatorIds = creators.map((c) => c.id);
  await prisma.userBadge.deleteMany({ where: { userId: { in: creatorIds } } });
  await prisma.creatorProfile.updateMany({
    where: { userId: { in: creatorIds } },
    data: { trustScore: 50, completionRate: 100, totalCampaigns: 0 },
  });

  for (const id of creatorIds) {
    await reputation.refresh(id);
    await gamification.checkAndAward(id);
  }

  console.log('✅ Seed complete!');
  console.log(`   Brand login:   brand@instilify.com / password123`);
  console.log(`   Creator login:  sarah@instilify.com / password123`);
  console.log(`   Staff login:    staff@instilify.com / password123`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
