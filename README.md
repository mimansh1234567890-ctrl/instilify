<div align="center">

# ✨ Instilify

### The Creator Commerce Marketplace

**Where Brands Find Creators. Creators Find Opportunity. Agencies Manage Everything.**

[![CI](https://img.shields.io/badge/CI-passing-brightgreen?style=flat-square&logo=githubactions)](https://github.com/instilify/instilify/actions)
[![TypeScript](https://img.shields.io/badge/TypeScript-100%25-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Expo SDK](https://img.shields.io/badge/Expo_SDK-57-000020?style=flat-square&logo=expo)](https://expo.dev/)
[![NestJS](https://img.shields.io/badge/NestJS-v11-E0234E?style=flat-square&logo=nestjs)](https://nestjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?style=flat-square&logo=prisma)](https://www.prisma.io/)
[![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

---

*A full-stack, production-ready 3-sided marketplace built with Expo, NestJS, PostgreSQL & Redis.*
*117 screens · 49 backend modules · 86,500+ lines of TypeScript · 222 passing tests*

</div>

---

## 🎯 What is Instilify?

Instilify is a **creator commerce platform** that connects three key players in the influencer marketing ecosystem:

| 👤 **Creators** | 🏢 **Brands** | 🏛️ **Agencies** |
|:---|:---|:---|
| Discover campaign opportunities | Find & hire verified creators | Manage multiple brand portfolios |
| Apply, negotiate, and get paid | Run campaigns with escrow-backed payments | Track talent rosters & availability |
| Track earnings & analytics | Real-time chat with creators | Consolidated billing & invoicing |
| Build a verified portfolio | AI-powered creator discovery | Revenue analytics across all clients |

---

## 🏗️ Architecture

```mermaid
graph TB
    subgraph Client["📱 Client Layer"]
        Mobile["Expo App<br/>iOS · Android · Web"]
        Web["Next.js Marketing Site"]
    end

    subgraph API["⚡ API Layer"]
        NestJS["NestJS v11<br/>49 Domain Modules"]
        Guards["JWT Auth · Roles Guard · Throttler"]
        WS["WebSocket Gateway<br/>Real-time Chat & Notifications"]
    end

    subgraph Data["💾 Data Layer"]
        PG["PostgreSQL 16<br/>Prisma ORM"]
        Redis["Redis 7<br/>Sessions · Cache · Queues"]
        S3["S3-Compatible Storage<br/>Uploads & Media"]
    end

    subgraph Infra["🔧 Infrastructure"]
        Docker["Docker · docker-compose"]
        CI["GitHub Actions CI/CD"]
        Sentry["Sentry Error Tracking"]
        Prom["Prometheus Metrics"]
    end

    Mobile --> NestJS
    Web --> NestJS
    NestJS --> Guards
    NestJS --> WS
    NestJS --> PG
    NestJS --> Redis
    NestJS --> S3
    Docker --> PG
    Docker --> Redis
    CI --> NestJS
    CI --> Mobile
    NestJS --> Sentry
    NestJS --> Prom
```

---

## 📦 Project Structure

```
instilify/
├── app/                        # 117 Expo Router screens
│   ├── (tabs)/                 # Home · Campaigns · Chat · Wallet · Profile
│   ├── agency-dashboard.tsx    # Agency command center
│   ├── discover.tsx            # Creator marketplace
│   ├── campaign-detail.tsx     # Campaign lifecycle
│   ├── negotiate.tsx           # Price negotiation
│   └── ...84 more routes
├── components/                 # 16 shared UI components
│   ├── Charts.tsx              # BarChart, Sparkline, StatCard
│   ├── FeatureGate.tsx         # Feature flag wrapper
│   └── ...
├── constants/
│   ├── theme.ts                # Design tokens (palette, spacing, radius)
│   └── mockData.ts             # Demo seed data
├── lib/                        # Core business logic
│   ├── auth.tsx                # Session management
│   ├── api.ts                  # API client (41 methods)
│   ├── campaigns.tsx           # Campaign state
│   ├── chat.tsx                # Real-time messaging
│   └── ...
├── server/                     # NestJS Backend
│   ├── src/
│   │   ├── auth/               # JWT + Google OAuth + 2FA
│   │   ├── campaigns/          # Campaign CRUD + lifecycle
│   │   ├── chat/               # WebSocket messaging
│   │   ├── discover/           # AI-powered creator search
│   │   ├── wallet/             # Escrow + payouts
│   │   ├── agency/             # Multi-brand management
│   │   └── ...45 more modules
│   ├── prisma/                 # Schema + migrations
│   ├── Dockerfile              # Production container
│   └── docker-compose.yml      # Postgres + Redis
├── web/                        # Next.js marketing site
└── .github/workflows/ci.yml    # Automated CI pipeline
```

---

## 🚀 Quick Start

### Prerequisites

- **Node.js 22+** · **Docker Desktop** · **Expo CLI** (`npx expo`)

### 1. Start the Backend

```bash
cd server
npm install
cp .env.example .env            # Fill JWT_SECRET, rest matches docker-compose
docker compose up -d             # Postgres on :5433, Redis on :6380
npx prisma generate
npx prisma migrate deploy
npm run db:seed                  # Load demo data
npm run dev                      # API → http://localhost:3001
```

### 2. Start the Mobile App

```bash
# From repo root
npm install
npm start                        # Scan QR for iOS/Android, or press 'w' for web
```

### 3. Start the Marketing Site (optional)

```bash
cd web
npm install
npm run dev                      # → http://localhost:3000
```

---

## ✅ Running Tests

All three projects are independently testable and CI validates them on every push.

```bash
# Frontend (222 tests)
npm test

# Backend
cd server && npm test

# Type safety
npm run typecheck                 # Frontend
cd server && npm run typecheck    # Backend

# E2E (requires running DB)
cd server && npm run test:e2e
```

---

## 🔐 Security & Auth

| Feature | Implementation |
|---------|---------------|
| **Authentication** | JWT access + refresh tokens with automatic rotation |
| **Two-Factor Auth** | TOTP (authenticator app) with encrypted secrets at rest |
| **Role-Based Access** | `RolesGuard` enforces BRAND / CREATOR / ADMIN on every endpoint |
| **Rate Limiting** | `@nestjs/throttler` on all public endpoints |
| **Secrets** | `expo-secure-store` (native) / `localStorage` (web) — never in plaintext |
| **CORS & Helmet** | Hardened HTTP headers in production |

---

## 💰 Money & Escrow

- All amounts are **INR** with lakh/crore formatting (`₹1,18,000` not `$118,000`)
- Internal representation uses **paise** (1/100 rupee) to avoid floating-point errors
- Escrow flow: **Brand funds → Hold → Milestone approved → Creator payout**
- `lib/money.ts` handles all conversions — no raw `toLocaleString` calls

---

## 🧩 Backend Modules (49)

<details>
<summary>Click to expand full module list</summary>

| Domain | Modules |
|--------|---------|
| **Core** | `auth` · `users` · `profile` · `account` |
| **Commerce** | `campaigns` · `proposals` · `offers` · `contracts` · `milestones` |
| **Money** | `wallet` · `payments` · `earnings` · `invoices` · `ledger` · `receipts` · `refunds` · `tax` · `financial` |
| **Communication** | `chat` · `notifications` · `calendar` · `timeline` |
| **Discovery** | `discover` · `search` · `saved` · `reviews` · `referrals` |
| **Content** | `content` · `uploads` · `storage` · `social` |
| **Trust** | `trust` · `integrity` · `disputes` · `cancellations` · `audit` |
| **Intelligence** | `ai` · `analytics` · `reports` · `tracking` |
| **Operations** | `operations` · `scheduler` · `crm` · `teams` · `gamification` |
| **Agency** | `agency` (multi-brand dashboard, roster, billing) |
| **Infra** | `health` · `config` · `observability` · `common` |

</details>

---

## 🎨 Design System

Dark-only theme with a curated palette. Import from `constants/theme.ts`:

```typescript
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';

// Usage
backgroundColor: palette.surface          // #16161E
borderRadius: radius.lg                   // 16
padding: spacing.lg                       // 20
borderColor: alpha(palette.primary, 0.25) // rgba(124, 58, 237, 0.25)
```

| Token | Values |
|-------|--------|
| **Colors** | `primary` (violet) · `mint` · `pink` · `blue` · `amber` · `red` |
| **Surfaces** | `bg` → `surface` → `surfaceRaised` → `surfaceHigh` |
| **Text** | `text` → `textDim` → `textGhost` |
| **Gradients** | `primary` · `mint` · `warm` · `surface` (LinearGradient tuples) |

---

## 🐳 Docker & Deployment

```bash
# Build production image
docker build -t instilify-backend ./server

# Run with compose (includes Postgres + Redis)
cd server && docker compose up -d

# Health checks
curl http://localhost:3001/api/health/live    # Process alive?
curl http://localhost:3001/api/health/ready   # DB + Redis connected?
```

### Production Deployment

| Target | Recommendation |
|--------|---------------|
| **Backend** | Railway / Render / AWS ECS with the Docker image |
| **Database** | Supabase / Neon / RDS PostgreSQL |
| **Mobile** | `eas build` → App Store + Google Play |
| **Web** | Vercel (automatic from Next.js) |

---

## 📊 Project Stats

| Metric | Value |
|--------|-------|
| **Total Lines of Code** | 86,500+ TypeScript |
| **App Screens** | 117 routes |
| **Backend Modules** | 49 domain modules |
| **Shared Components** | 16 |
| **API Methods** | 41 client-side endpoints |
| **Test Coverage** | 222 passing tests |
| **Backend Files** | 258 TypeScript files |
| **CI Pipeline** | GitHub Actions (typecheck + test + Docker build) |

---

## 🗺️ Roadmap

- [ ] Push notifications via Expo EAS
- [ ] Google OAuth credential setup
- [ ] Stripe/Razorpay payment gateway integration
- [ ] Instagram & YouTube API connectors for real audience data
- [ ] Admin dashboard (web-based)
- [ ] Playwright E2E test suite
- [ ] CDN-backed media uploads
- [ ] Multi-language support (Hindi, Tamil, Telugu)

---

## 🤝 Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Run checks: `npm run typecheck && npm test`
4. Commit (`git commit -m 'feat: add amazing feature'`)
5. Push to the branch (`git push origin feature/amazing-feature`)
6. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License — see [LICENSE](./LICENSE) for details.

---

<div align="center">

**Built with ❤️ for the Indian Creator Economy**

[Report Bug](https://github.com/instilify/instilify/issues) · [Request Feature](https://github.com/instilify/instilify/issues)

</div>
