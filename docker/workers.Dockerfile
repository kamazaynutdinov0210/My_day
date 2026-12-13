# Production image for My Day background workers.
# docker-compose starts this image once per worker with a different command.
# Pinned by digest (V2-14): bump deliberately, not via a moving tag.
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
# Prisma's query/schema engines need OpenSSL; Alpine does not ship it.
RUN apk add --no-cache openssl libc6-compat
# Install pnpm directly so containers never try to download it at runtime.
RUN npm install -g pnpm@9.15.9

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm db:generate
RUN pnpm --filter @my-day/worker-reminders build
RUN pnpm --filter @my-day/worker-analytics build
RUN pnpm --filter @my-day/worker-notifications build

# Isolated production deployment (V2-01): `pnpm deploy` of the reminders
# worker provides node_modules (a superset of the other workers' deps:
# analytics/notifications only need @prisma/client). The generated Prisma
# client is copied in because deploy runs with --ignore-scripts.
FROM base AS deploy
WORKDIR /app
COPY --from=builder /app /app
RUN pnpm --filter @my-day/worker-reminders deploy --prod --ignore-scripts /deploy \
 && mkdir -p /deploy/node_modules/.prisma \
 && cp -r /app/node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client /deploy/node_modules/.prisma/client \
 && mkdir -p /deploy/workers/reminders /deploy/workers/analytics /deploy/workers/notifications \
 && cp -r /app/workers/reminders/dist /deploy/workers/reminders/dist \
 && cp -r /app/workers/analytics/dist /deploy/workers/analytics/dist \
 && cp -r /app/workers/notifications/dist /deploy/workers/notifications/dist \
 && rm -rf /deploy/apps /deploy/src

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node --from=deploy /deploy /app
USER node
CMD ["node", "workers/reminders/dist/index.js"]
