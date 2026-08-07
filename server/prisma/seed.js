"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcrypt = require("bcryptjs");
const prisma = new client_1.PrismaClient();
async function main() {
    console.log('🌱 Seeding Instilify database...');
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
            role: client_1.Role.BRAND,
            provider: client_1.AuthProvider.EMAIL,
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
                role: client_1.Role.CREATOR,
                provider: client_1.AuthProvider.EMAIL,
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
                followers: c.followers,
                engagement: c.engagement,
                ratePerPost: c.rate,
                platforms: ['instagram', 'tiktok', 'youtube'],
                location: 'United States',
                trustScore: 75 + Math.floor(Math.random() * 25),
            },
        });
        creators.push(user);
    }
    const campaigns = [
        { title: 'Summer Vibes Collection', status: client_1.CampaignStatus.ACTIVE, budget: 1500000, niche: 'Lifestyle' },
        { title: 'Tech Unboxing Series', status: client_1.CampaignStatus.ACTIVE, budget: 2800000, niche: 'Tech' },
        { title: 'Fitness Challenge 2026', status: client_1.CampaignStatus.OPEN, budget: 1250000, niche: 'Fitness' },
        { title: 'Beauty Essentials Launch', status: client_1.CampaignStatus.DRAFT, budget: 3500000, niche: 'Fashion' },
        { title: 'Sustainable Fashion Week', status: client_1.CampaignStatus.COMPLETED, budget: 1800000, niche: 'Fashion' },
    ];
    for (const c of campaigns) {
        const campaign = await prisma.campaign.create({
            data: {
                ownerId: brand.id,
                title: c.title,
                description: `${c.title} — a premium brand campaign by Nike`,
                brief: `Create engaging content around ${c.title.toLowerCase()}. Must include brand mentions and product shots.`,
                status: c.status,
                budget: c.budget,
                maxCreators: 20,
                niche: c.niche,
                platforms: ['instagram', 'tiktok'],
                startDate: new Date(),
                endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            },
        });
        await prisma.milestone.createMany({
            data: [
                { campaignId: campaign.id, title: 'Content Brief Review', amount: Math.floor(c.budget * 0.2) },
                { campaignId: campaign.id, title: 'First Draft Submission', amount: Math.floor(c.budget * 0.3) },
                { campaignId: campaign.id, title: 'Final Content Delivery', amount: Math.floor(c.budget * 0.5) },
            ],
        });
        if (c.status !== client_1.CampaignStatus.DRAFT) {
            for (let i = 0; i < Math.min(3, creators.length); i++) {
                await prisma.campaignApplication.create({
                    data: {
                        campaignId: campaign.id,
                        creatorId: creators[i].id,
                        status: c.status === client_1.CampaignStatus.ACTIVE ? 'ACCEPTED' : 'PENDING',
                        pitch: `I'd love to collaborate on ${c.title}!`,
                        proposedRate: creatorsData[i].rate,
                    },
                });
            }
        }
    }
    for (let i = 0; i < 3; i++) {
        const convo = await prisma.conversation.create({
            data: {
                users: {
                    createMany: {
                        data: [{ userId: brand.id }, { userId: creators[i].id }],
                    },
                },
            },
        });
        await prisma.message.createMany({
            data: [
                { conversationId: convo.id, senderId: creators[i].id, text: `Hey! I loved the brief for the campaign 🔥` },
                { conversationId: convo.id, senderId: brand.id, text: `Thanks! Let me know if you have any questions.` },
                { conversationId: convo.id, senderId: creators[i].id, text: `Sure, I can deliver by Friday! 🎬` },
            ],
        });
    }
    await prisma.transaction.createMany({
        data: [
            { userId: brand.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -250000, description: 'Escrow funded — Summer Vibes' },
            { userId: creators[0].id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 237500, description: 'Payment — Summer Vibes milestone 1' },
            { userId: creators[0].id, type: 'PLATFORM_FEE', status: 'COMPLETED', amount: -12500, description: 'Platform fee (5%)' },
            { userId: creators[1].id, type: 'ESCROW_RELEASE', status: 'COMPLETED', amount: 180000, description: 'Payment — Tech Unboxing milestone 1' },
            { userId: brand.id, type: 'ESCROW_FUND', status: 'COMPLETED', amount: -280000, description: 'Escrow funded — Tech Unboxing' },
        ],
    });
    await prisma.notification.createMany({
        data: [
            { userId: creators[0].id, type: client_1.NotificationType.PAYMENT, title: 'Escrow Released', body: 'Nike campaign — $2,375 has been credited to your wallet.' },
            { userId: creators[0].id, type: client_1.NotificationType.CAMPAIGN, title: 'Milestone Completed', body: 'Summer Vibes — First Draft approved!' },
            { userId: brand.id, type: client_1.NotificationType.SOCIAL, title: 'New Application', body: 'Sarah Chen applied to Summer Vibes campaign.' },
            { userId: brand.id, type: client_1.NotificationType.AI, title: 'AI Match Found', body: '5 new creators match your Fitness Challenge criteria.' },
            { userId: brand.id, type: client_1.NotificationType.SYSTEM, title: 'Profile Verified', body: 'Your brand identity verification is approved ✅' },
        ],
    });
    console.log('✅ Seed complete!');
    console.log(`   Brand login:   brand@instilify.com / password123`);
    console.log(`   Creator login:  sarah@instilify.com / password123`);
}
main()
    .catch((e) => { console.error(e); process.exit(1); })
    .finally(async () => { await prisma.$disconnect(); });
//# sourceMappingURL=seed.js.map