import { PrismaClient, UserRole, AuthProvider, CampaignStatus, NotificationType, ContentPlatform } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/**
 * Refuses to seed anything that is not obviously a local development database.
 *
 * This script creates accounts whose password is `password123`. Run against a
 * production URL — a mistyped env var, a shell with the wrong DATABASE_URL
 * exported — it would plant working credentials in the live system, and the
 * demo brand and creator would be real logins. There was no guard at all.
 *
 * The check is deliberately conservative: a recognised local host, or an
 * explicit ALLOW_SEED=1 for the rare case of seeding a remote scratch
 * database on purpose.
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
  console.log('🌱 Seeding Instilify database...');

  // ── Demo Users ──
  const password = await bcrypt.hash('password123', 12);

  const brand = await prisma.user.upsert({
    where: { email: 'brand@instilify.com' },
    update: {},
    create: {
      email: 'brand@instilify.com',
      passwordHash: password,
      name: 'Nike Marketing',
      handle: 'nike_team',
      bio: 'Global sportswear brand connecting with top creators',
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
      companyName: 'Nike Inc.',
      industry: 'Sportswear',
      website: 'https://nike.com',
      description: 'Just Do It.',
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
        description: `${c.title} — a premium brand campaign by Nike`,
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
    await prisma.milestone.createMany({
      data: [
        { campaignId: campaign.id, title: 'Content Brief Review', amount: Math.floor(c.budget * 0.2) },
        { campaignId: campaign.id, title: 'First Draft Submission', amount: Math.floor(c.budget * 0.3) },
        { campaignId: campaign.id, title: 'Final Content Delivery', amount: Math.floor(c.budget * 0.5) },
      ],
    });

    // Add applications from creators
    if (c.status !== CampaignStatus.DRAFT) {
      for (let i = 0; i < Math.min(3, creators.length); i++) {
        await prisma.campaignApplication.create({
          data: {
            campaignId: campaign.id,
            creatorId: creators[i].id,
            status: c.status === CampaignStatus.ACTIVE ? 'ACCEPTED' : 'PENDING',
            pitch: `I'd love to collaborate on ${c.title}!`,
            proposedRate: creatorsData[i].rate,
          },
        });
      }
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

  // ── Demo Transactions ──
  // Every transaction belongs to a wallet and carries a net amount, so the
  // wallets have to exist first.
  const walletFor = async (userId: string) =>
    prisma.wallet.upsert({ where: { userId }, create: { userId }, update: {} });

  const brandWallet = await walletFor(brand.id);
  const c0Wallet = await walletFor(creators[0].id);
  const c1Wallet = await walletFor(creators[1].id);

  await prisma.transaction.createMany({
    data: [
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -250000, netAmount: -250000, description: 'Escrow funded — Summer Vibes' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 237500, netAmount: 237500, description: 'Payment — Summer Vibes milestone 1' },
      { userId: creators[0].id, walletId: c0Wallet.id, type: 'PLATFORM_FEE', status: 'COMPLETED', amount: -12500, netAmount: -12500, description: 'Platform fee (5%)' },
      { userId: creators[1].id, walletId: c1Wallet.id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 180000, netAmount: 180000, description: 'Payment — Tech Unboxing milestone 1' },
      { userId: brand.id, walletId: brandWallet.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -280000, netAmount: -280000, description: 'Escrow funded — Tech Unboxing' },
    ],
  });

  // ── Demo Notifications ──
  await prisma.notification.createMany({
    data: [
      { userId: creators[0].id, type: NotificationType.PAYMENT, title: 'Escrow Released', body: 'Nike campaign — ₹2,375 has been credited to your wallet.' },
      { userId: creators[0].id, type: NotificationType.CAMPAIGN, title: 'Milestone Completed', body: 'Summer Vibes — First Draft approved!' },
      { userId: brand.id, type: NotificationType.APPLICATION, title: 'New Application', body: 'Sarah Chen applied to Summer Vibes campaign.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'AI Match Found', body: '5 new creators match your Fitness Challenge criteria.' },
      { userId: brand.id, type: NotificationType.SYSTEM, title: 'Profile Verified', body: 'Your brand identity verification is approved ✅' },
    ],
  });

  console.log('✅ Seed complete!');
  console.log(`   Brand login:   brand@instilify.com / password123`);
  console.log(`   Creator login:  sarah@instilify.com / password123`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
