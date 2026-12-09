# Production image for My Day background workers.
# docker-compose starts this image once per worker with a different command.
FROM node:22-alpine AS base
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

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app /app
RUN chown -R node:node /app
USER node
CMD ["node", "workers/reminders/dist/index.js"]
