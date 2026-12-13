# Production image for @my-day/web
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
# Rewrites are resolved during `next build`, so the internal API origin must be
# present at build time (the browser never talks to it directly).
ARG API_URL=http://api:3001
ENV API_URL=$API_URL
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID=
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
RUN pnpm install --frozen-lockfile
# Workspace packages are resolved from their build output, so build them first.
RUN pnpm --filter @my-day/types build
RUN pnpm --filter @my-day/web build

# Isolated production deployment of the web package (V2-01). `pnpm prune`
# on a trimmed workspace breaks hoisted links, so use `pnpm deploy`; the
# production build output (.next, minus its cache) is copied in explicitly
# because deploy only takes package files.
FROM base AS deploy
WORKDIR /app
COPY --from=builder /app /app
RUN pnpm --filter @my-day/web deploy --prod --ignore-scripts /deploy \
 && cp -r /app/apps/web/.next /deploy/.next \
 && rm -rf /deploy/.next/cache /deploy/apps \
        /deploy/node_modules/.pnpm/@next+swc-linux-x64-gnu@* \
        /deploy/node_modules/.pnpm/@img+sharp-libvips-linux-x64@* \
        /deploy/node_modules/.pnpm/@img+sharp-linux-x64@*

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node --from=deploy /deploy /app
USER node
EXPOSE 3000
CMD ["pnpm", "start"]
