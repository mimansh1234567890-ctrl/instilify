# Contributing to Instilify

Thank you for your interest in contributing to Instilify! 🎉

## 🚀 Getting Started

1. **Fork** the repository
2. **Clone** your fork locally
3. **Install** dependencies for the project you want to work on:

```bash
# Mobile app (repo root)
npm install

# Backend
cd server && npm install

# Marketing site
cd web && npm install
```

4. **Set up** the backend services:

```bash
cd server
cp .env.example .env
docker compose up -d
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

## 🏗️ Development Workflow

### Branch Naming

Use descriptive branch names:
- `feat/campaign-analytics` — new features
- `fix/wallet-balance-display` — bug fixes
- `refactor/auth-token-refresh` — code improvements
- `docs/api-endpoints` — documentation updates

### Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add campaign analytics dashboard
fix: correct wallet balance calculation
refactor: simplify auth token refresh logic
docs: update API endpoint documentation
test: add campaign creation unit tests
chore: update dependencies
```

### Before Submitting a PR

Run all checks — CI runs these same commands:

```bash
# Frontend
npm run typecheck
npm test

# Backend
cd server
npm run typecheck
npm test
npm run build
```

## 📁 Project Structure

| Directory | What it is | When to touch |
|-----------|-----------|---------------|
| `app/` | Expo Router screens | Adding/modifying UI screens |
| `components/` | Shared React Native components | Reusable UI patterns |
| `constants/theme.ts` | Design tokens | **Never use raw hex codes** — add tokens here |
| `lib/` | Business logic & API client | State management, API calls |
| `server/src/` | NestJS backend modules | API endpoints, business rules |
| `server/prisma/` | Database schema & migrations | Schema changes |
| `web/` | Next.js marketing site | Landing page only |

## 🎨 Styling Rules

1. **Always** import from `constants/theme.ts` — no raw hex codes or magic numbers
2. **Always** use `palette.*` for colors, `spacing.*` for padding/margins, `radius.*` for border radius
3. **Always** use `alpha(color, opacity)` instead of `rgba()` strings
4. Dark theme only — there is no light mode

```typescript
// ✅ Correct
import { palette, spacing, radius, alpha } from '@/constants/theme';
backgroundColor: palette.surface
padding: spacing.lg
borderColor: alpha(palette.primary, 0.25)

// ❌ Wrong
backgroundColor: '#16161E'
padding: 20
borderColor: 'rgba(124, 58, 237, 0.25)'
```

## 💰 Money Rules

- All amounts are **INR** with Indian formatting (lakh/crore)
- Internal amounts use **paise** (integer, 100 paise = ₹1)
- Use `lib/money.ts` for all formatting — never `toLocaleString('en-US')`
- Never display `$` — this is an Indian product

## 🗄️ Database Rules

- **Always** use `prisma migrate dev --name <what-changed>` for schema changes
- **Never** use `prisma db push` — it leaves no migration history
- Postgres runs on port **5433** (not 5432) and Redis on **6380** (not 6379)
- Keep `.env` out of git — it's gitignored for a reason

## 🤝 Code Review

All PRs require:
- [ ] TypeScript compilation passes (`npm run typecheck`)
- [ ] All tests pass (`npm test`)
- [ ] Backend builds successfully (`npm run build`)
- [ ] No new `any` types without justification
- [ ] Follows the styling rules above

## 📝 License

By contributing, you agree that your contributions will be licensed under the MIT License.
