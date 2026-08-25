# Instilify — Creator Commerce Operating System

> The all-in-one platform for influencer marketing. Manage deals, payments, campaigns, contracts, and AI-powered growth tools.

---

## 🏗 Architecture

```
instilify/
├── server/          # NestJS REST API + WebSocket (Port 3001)
├── app/             # React Native + Expo Mobile App
├── web/             # Next.js Marketing Site + Admin Dashboard
├── render.yaml      # Render.com IaC Blueprint
└── APP_STORE_LISTING.md
```

| Component | Stack | Tests |
|-----------|-------|-------|
| **Backend** | NestJS, Prisma, PostgreSQL, Redis, Sentry | 1,227 tests |
| **Mobile** | React Native, Expo Router, Zustand | 270 tests |
| **Web** | Next.js 16, Tailwind CSS, Framer Motion | Lint + Build |

---

## 🚀 Quick Start

### Prerequisites
- Node.js ≥ 20
- PostgreSQL 15+
- Redis 7+
- Docker (optional)

### 1. Backend

```bash
cd server
cp .env.example .env       # Fill in your database URL, JWT secret, etc.
npm install
npx prisma migrate dev     # Create tables
npm run db:seed             # Seed demo data
npm run dev                 # Starts on http://localhost:3001
```

API docs available at: **http://localhost:3001/api/docs**

### 2. Mobile App

```bash
# From the project root
npm install
npx expo start             # Opens Expo DevTools
```

Press `i` for iOS Simulator, `a` for Android Emulator, or scan the QR code with Expo Go.

### 3. Marketing Website + Admin Dashboard

```bash
cd web
npm install
npm run dev                # Starts on http://localhost:3000
```

- Marketing page: http://localhost:3000
- Admin dashboard: http://localhost:3000/admin

---

## 🐳 Docker (Backend)

```bash
cd server
docker compose up -d       # Starts PostgreSQL + Redis + API
```

Or build standalone:

```bash
docker build -t instilify-api ./server
docker run -p 3001:3001 --env-file server/.env instilify-api
```

---

## 🧪 Testing

```bash
# Backend tests (1,205 tests across 61 suites)
cd server && npm run test:e2e

# Backend unit tests
cd server && npm test

# Frontend unit tests (222 tests)
npm test    # from project root

# Load testing
cd server && npx ts-node scripts/load-test.ts
```

---

## 📦 Deployment

### Backend → Render.com
1. Push to GitHub
2. Go to Render → Blueprints → New Blueprint Instance
3. Connect your repo — `render.yaml` handles everything
4. Add real API keys in the Render dashboard (Cashfree, OpenAI, Sentry, etc.)

### Web → Vercel
1. Go to Vercel → Add New Project
2. Connect your repo, set Root Directory to `web/`
3. Set `NEXT_PUBLIC_API_URL` environment variable
4. Deploy

### Mobile → Expo (EAS)
```bash
npx eas login
npx eas build --profile production --platform all
npx eas submit --platform all    # Push to App Store / Play Store
```

---

## 🔐 Security

- **Authentication**: JWT with refresh tokens + optional TOTP 2FA
- **Rate Limiting**: 120 req/min globally via `@nestjs/throttler`
- **Encryption**: Helmet security headers, CORS allowlist
- **Escrow**: Funds are held in escrow and released only on milestone approval
- **Audit Trail**: Every sensitive action is logged with user ID, IP, and timestamp
- **Sentry**: Production error monitoring with PII redaction

---

## 📁 Backend Modules (53)

| Category | Modules |
|----------|---------|
| **Core** | Auth, Users, Account, Profile |
| **Commerce** | Campaigns, Contracts, Offers, Proposals, Milestones |
| **Financial** | Wallet, Payments, Ledger, Earnings, Invoices, Receipts, Tax, Refunds |
| **Communication** | Chat, Notifications |
| **Content** | Content, Calendar, Uploads, Storage |
| **Discovery** | Discover, Search, Reviews, Social, Tracking |
| **Operations** | Operations, Integrity, Trust, Disputes, Cancellations |
| **Growth** | Gamification, Referrals, Analytics |
| **Organization** | Teams, Agency, CRM, Timeline |
| **AI** | AI (Caption Generator, Assistant) |
| **Infrastructure** | Health, Observability, Scheduler, Redis, Prisma |

---

## 📱 Mobile Screens (111)

Deal Tracker, Campaign Discovery, AI Assistant, Caption Generator, Content Calendar, Creator Wrapped, Agency Dashboard, Escrow Management, Contract Signing, Chat, Notifications, Settings, Profile, Achievements, Leaderboard, Reviews, Search, Wallet, Payouts, CRM, Contacts, Tags & Segments, Outreach Templates, Follow-up Queue, Content Library, Content Scheduler, File Browser, Hashtag Research, Collab Finder, Competitor Analysis, Media Kit Editor, Bio Link, Audit Logs, Privacy Settings, Subscription, Help Center, and many more.

---

## 🛠 Scripts

```bash
npm run grant-admin         # Promote a user to staff
npm run preflight           # Pre-deployment environment check
npm run verify:screens      # Verify all mobile screens are wired
npx ts-node scripts/load-test.ts  # Run load tests
npx ts-node scripts/seed-escrow.ts  # Seed escrow test data
```

---

## 📄 License

Proprietary — © 2026 Instilify. All rights reserved.
