FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

# curl for the healthcheck below. Alpine has none by default, and a HEALTHCHECK
# that cannot run reports unhealthy for ever.
RUN apk add --no-cache curl

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./

# Not root. The default user owns the filesystem, so a flaw that gets code
# execution gets it with write access to the whole image.
USER node

EXPOSE 3001

# `live` deliberately, not `ready`.
#
# Readiness fails when Postgres or Redis is briefly unreachable, and an
# orchestrator reading that as an unhealthy *container* would restart the API
# during a database blip — turning a recoverable dependency wobble into a
# crash-loop. Liveness answers the question a healthcheck should ask: is this
# process still able to serve at all.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3001/api/health/live || exit 1

# Migrations run as their own step, not on boot.
#
# `migrate deploy` inside the start command races every replica against every
# other one on a scale-up, and a failed migration then presents as a crash-
# looping app rather than a failed release. A release job runs this once:
#
#   docker run --rm --env-file .env <image> npm run migrate:deploy
#
# and only then rolls the new image out.
CMD ["node", "dist/main"]
