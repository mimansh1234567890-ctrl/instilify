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

  const brand = await prisma.user.upsert({
    where: { email: 'brand@instilify.com' },
    update: {},
    create: {
      email: 'brand@instilify.com',
      passwordHash: password,
      /* Was 'Nike Marketing' / @nike_team, with companyName 'Nike Inc.',
         nike.com and "Just Do It." below — on a `verified: true` account, on a
         platform where brand accounts hire creators and move money. Seed data
         reaches whatever database it is pointed at, and a verified account
         impersonating a real company is not something to leave one command
         away from staging. Fictional, and obviously so. */
      name: 'Northwind Sportswear',
      handle: 'northwind_team',
      bio: 'Sportswear brand working with creators across India',
      role: UserRole.BRAND,
      provider: AuthProvider.EMAIL,
      verified: true,
    },
  });

  await prisma.brandProfile.upsert({
    where: { userId: brand.id },
    update: {},
    create: {
      userId: brand.id,
      companyName: 'Northwind Sportswear Pvt Ltd',
      industry: 'Sportswear',
      website: 'https://example.com',
      description: 'Performance kit, made for Indian conditions.',
    },
  });

  const staff = await prisma.user.upsert({
    where: { email: 'staff@instilify.com' },
    update: {},
    create: {
      email: 'staff@instilify.com',
      passwordHash: password,
      name: 'Instilify Staff',
      handle: 'instilify_admin',
      bio: 'Platform Staff',
      role: UserRole.ADMIN,
      provider: AuthProvider.EMAIL,
      verified: true,
    },
  });

  const creators = [];
  const creatorsData = [
    { email: 'sarah@instilify.com', name: 'Sarah Chen', handle: 'sarahcreates', niche: 'Lifestyle', followers: 2400000, engagement: 4.8, rate: 250000 },
    { email: 'alex@instilify.com', name: 'Alex Rivera', handle: 'alexrivera', niche: 'Tech', followers: 890000, engagement: 6.2, rate: 120000 },
    { email: 'priya@instilify.com', name: 'Priya Sharma', handle: 'priyastyle', niche: 'Fashion', followers: 1800000, engagement: 5.1, rate: 300000 },
    { email: 'marcus@instilify.com', name: 'Marcus Johnson', handle: 'marcusfits', niche: 'Fitness', followers: 560000, engagement: 7.8, rate: 80000 },
    { email: 'yuki@instilify.com', name: 'Yuki Tanaka', handle: 'yukieats', niche: 'Food', followers: 1200000, engagement: 5.5, rate: 180000 },
    { email: 'david@instilify.com', name: 'David Kim', handle: 'davidfilms', niche: 'Film', followers: 3100000, engagement: 3.9, rate: 500000 },
  ];

  for (const c of creatorsData) {
    const user = await prisma.user.upsert({
      where: { email: c.email },
      update: {},
      create: {
        email: c.email,
        passwordHash: password,
        name: c.name,
        handle: c.handle,
        bio: `${c.niche} creator on Instilify ✨`,
        role: UserRole.CREATOR,
        provider: AuthProvider.EMAIL,
        verified: c.followers > 1000000,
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
        trustScore: 75 + Math.floor(Math.random() * 25),
      },
    });

    creators.push(user);
  }

  // ── Badges ──
  const badgeTopCreator = await prisma.badge.upsert({
    where: { name: 'Top 1% Creator' },
    update: {},
    create: {
      name: 'Top 1% Creator',
      description: 'Achieved top 1% engagement on the platform.',
      category: 'achievement',
    },
  });

  const badgeVerified = await prisma.badge.upsert({
    where: { name: 'Verified Talent' },
    update: {},
    create: {
      name: 'Verified Talent',
      description: 'Passed identity and portfolio verification.',
      category: 'trust',
    },
  });

  /* Criteria keys are typed against the service's stat keys — see
     src/gamification/badge-catalogue.ts for why that matters. */
  for (const b of BADGE_CATALOGUE) {
    await prisma.badge.upsert({
      where: { name: b.name },
      update: { description: b.description, category: b.category, criteria: b.criteria },
      create: b,
    });
  }

  await prisma.userBadge.createMany({
    data: [
      { userId: creators[0].id, badgeId: badgeTopCreator.id },
      { userId: creators[0].id, badgeId: badgeVerified.id },
      { userId: creators[1].id, badgeId: badgeVerified.id },
    ],
    skipDuplicates: true,
  });

  // ── Demo Campaigns ──
  const campaigns = [
    { title: 'Summer Vibes Collection', status: CampaignStatus.ACTIVE, budget: 1500000, niche: 'Lifestyle' },
    { title: 'Tech Unboxing Series', status: CampaignStatus.ACTIVE, budget: 2800000, niche: 'Tech' },
    { title: 'Fitness Challenge 2026', status: CampaignStatus.REVIEW, budget: 1250000, niche: 'Fitness' },
    { title: 'Beauty Essentials Launch', status: CampaignStatus.DRAFT, budget: 3500000, niche: 'Fashion' },
    { title: 'Sustainable Fashion Week', status: CampaignStatus.COMPLETED, budget: 1800000, niche: 'Fashion' },
  ];

  for (const c of campaigns) {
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
  const contact = await prisma.crmContact.create({
    data: {
      ownerId: brand.id,
      linkedUserId: creators[2].id,
      name: creatorsData[2].name,
      email: creatorsData[2].email,
      stage: 'negotiating',
      source: 'campaign',
    }
  });

  const deal = await prisma.crmDeal.create({
    data: {
      ownerId: brand.id,
      contactId: contact.id,
      title: 'Long-term Ambassador Deal',
      value: 1500000,
      stage: 'negotiation',
      probability: 70,
    }
  });

  await prisma.crmActivity.create({
    data: {
      ownerId: brand.id,
      contactId: contact.id,
      dealId: deal.id,
      type: 'meeting',
      title: 'Introductory Call',
      description: 'Discussed ambassador terms.',
      completed: true,
      completedAt: new Date(),
    }
  });

  // ── Demo Referrals ──
  const refCode = await prisma.referralCode.create({
    data: {
      userId: creators[0].id,
      code: 'SARAHVIP',
    }
  });

  await prisma.referral.create({
    data: {
      codeId: refCode.id,
      referrerId: creators[0].id,
      referredId: creators[1].id,
      status: 'rewarded',
      rewardAmount: 5000,
    }
  });

  // ── Demo Transactions ──
  const walletFor = async (userId: string) =>
    prisma.wallet.upsert({ where: { userId }, create: { userId }, update: {} });

  const brandWallet = await walletFor(brand.id);
  const c0Wallet = await walletFor(creators[0].id);
  const c1Wallet = await walletFor(creators[1].id);
  const c2Wallet = await walletFor(creators[2].id);

  await prisma.transaction.createMany({
    data: [
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -250000, netAmount: -250000, description: 'Escrow funded — Summer Vibes' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 237500, netAmount: 237500, description: 'Payment — Summer Vibes milestone 1' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'PLATFORM_FEE', status: 'COMPLETED', amount: -12500, netAmount: -12500, description: 'Platform fee (5%)' },
      { userId: creators[1].id, walletId: c1Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 180000, netAmount: 180000, description: 'Payment — Tech Unboxing milestone 1' },
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -280000, netAmount: -280000, description: 'Escrow funded — Tech Unboxing' },
    ],
  });

  // ── Invoices ──
  await prisma.invoice.create({
    data: {
      number: 'INV-2026-0001',
      fromUserId: creators[0].id,
      toUserId: brand.id,
      subtotal: 250000,
      total: 250000,
      currency: 'INR',
      status: InvoiceStatus.PAID,
      pdfUrl: 'https://example.com/invoice1.pdf',
      dueDate: new Date(),
    }
  });

  // ── Demo Notifications ──
  await prisma.notification.createMany({
    data: [
      { userId: creators[0].id, type: NotificationType.PAYMENT, title: 'Escrow Released', body: 'Northwind campaign — ₹2,375 has been credited to your wallet.' },
      { userId: creators[0].id, type: NotificationType.CAMPAIGN, title: 'Milestone Completed', body: 'Summer Vibes — First Draft approved!' },
      { userId: brand.id, type: NotificationType.APPLICATION, title: 'New Application', body: 'Sarah Chen applied to Summer Vibes campaign.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'AI Match Found', body: '5 new creators match your Fitness Challenge criteria.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'Profile Verified', body: 'Your brand identity verification is approved ✅' },
    ],
  });

  console.log('✅ Seed complete!');
  console.log(`   Brand login:   brand@instilify.com / password123`);
  console.log(`   Creator login:  sarah@instilify.com / password123`);
  console.log(`   Staff login:    staff@instilify.com / password123`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
