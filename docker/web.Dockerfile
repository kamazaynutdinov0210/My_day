# Production image for @my-day/web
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

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app /app
RUN chown -R node:node /app
USER node
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["pnpm", "start"]
