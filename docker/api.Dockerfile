# Production image for @my-day/api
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
# Workspace packages are resolved from their build output, so build them first.
RUN pnpm --filter @my-day/types build
RUN pnpm --filter @my-day/api build

# One-shot migration job (docker-compose `migrate` service). Needs the Prisma
# CLI (a devDependency) and the schema, but not the web/workers trees.
FROM base AS migrator-pruned
WORKDIR /app
COPY --from=builder /app /app
RUN rm -rf apps/web workers packages/api-client packages/ui packages/config packages/shared test-results \
 && rm -rf node_modules/.pnpm/next@* node_modules/.pnpm/@next+* \
        node_modules/.pnpm/@playwright+* node_modules/.pnpm/playwright* \
        node_modules/.pnpm/@turbo+* node_modules/.pnpm/turbo@* \
        node_modules/.pnpm/typescript@* node_modules/.pnpm/react@* \
        node_modules/.pnpm/react-dom@* node_modules/.pnpm/recharts@* \
        node_modules/.pnpm/sharp@* node_modules/.pnpm/@img+* \
        node_modules/.pnpm/es-toolkit@* node_modules/.pnpm/redux@* \
 && rm -rf node_modules/next node_modules/@next node_modules/@playwright \
        node_modules/playwright node_modules/turbo node_modules/typescript \
        node_modules/react node_modules/react-dom node_modules/recharts \
        node_modules/sharp 2>/dev/null; true

FROM base AS migrator
WORKDIR /app
COPY --chown=node:node --from=migrator-pruned /app /app
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy", "--schema", "prisma/schema.prisma"]

# Isolated production deployment of the API package only (V2-01).
# `pnpm prune` on a trimmed workspace breaks pnpm's hoisted links, so the
# runtime tree is produced by `pnpm deploy` instead: correct links, prod
# deps only. The generated Prisma client is copied in because deploy runs
# with --ignore-scripts (no postinstall generate).
FROM base AS deploy
WORKDIR /app
COPY --from=builder /app /app
RUN pnpm --filter @my-day/api deploy --prod --ignore-scripts /deploy \
 && mkdir -p /deploy/node_modules/.prisma \
 && cp -r /app/node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client /deploy/node_modules/.prisma/client \
 && cp -r /app/apps/api/dist /deploy/dist \
 && rm -rf /deploy/apps /deploy/src

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node --from=deploy /deploy /app
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
