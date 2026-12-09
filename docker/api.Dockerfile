# Production image for @my-day/api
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
# Workspace packages are resolved from their build output, so build them first.
RUN pnpm --filter @my-day/types build
RUN pnpm --filter @my-day/api build

# The full workspace is copied so pnpm's symlinked node_modules resolve at
# runtime. The image is larger than a `pnpm deploy` output but is reliable.
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app /app
RUN chown -R node:node /app
USER node
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]
