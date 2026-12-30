# Development Workflow

## 1. Prerequisites

Node.js ≥ 22.12, pnpm, Docker + Docker Compose. Copy `.env.example` to `.env`
and fill in local values before running anything (`docker compose up`
brings up Postgres with matching defaults for local dev).

## 2. Common commands

```
pnpm install
pnpm db:generate     # prisma generate
pnpm db:migrate       # prisma migrate dev
pnpm db:seed          # prisma/seed.ts — local dev catalog only
pnpm dev              # turbo run dev (web + api + workers, per turbo.json)
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm docker:up / pnpm docker:down
```

## 3. Git strategy (§41 of the brief)

Each agent works in its own branch:

```
feature/architecture
feature/backend-core
feature/frontend
feature/workers
feature/integrations
feature/analytics
feature/ai
feature/qa-devops
```

No two agents work simultaneously in one shared, uncommitted working
tree. Branches merge only after "Validation before merge" passes.

## 4. Validation before merge (§42 of the brief)

Every agent runs, and must pass, before merging:

```
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Plus any integration/E2E tests relevant to the changed module.

## 5. Definition of done (§43 of the brief)

A feature is done only when all of the following are true:

- Frontend implemented
- Backend implemented
- Database persistence works
- API works
- Validation exists
- Error handling exists
- Loading state exists
- Empty state exists
- Tests exist
- Build passes
- Types are compatible (frontend/backend share `packages/types`)
- Documentation is updated (the relevant `docs/*.md`)
- Secrets are not exposed (no key/token in a frontend bundle or committed file)

## 6. Reporting standard (§44 of the brief)

After finishing a task, each agent reports in this exact shape:

```
ROLE:
TASK:

IMPLEMENTED:

FILES CREATED:

FILES MODIFIED:

API CHANGES:

DATABASE CHANGES:

SHARED TYPE CHANGES:

EVENT CHANGES:

DEPENDENCIES ADDED:

ENVIRONMENT VARIABLES:

TESTS ADDED:

VALIDATION RESULTS:

INTEGRATION NOTES:

KNOWN ISSUES:
```

## 7. Development phases (§46 of the brief)

1. **Architecture** — this phase. Architect AI produces `docs/`,
   `prisma/schema.prisma`, `packages/types/`, workspace config.
2. **Foundation** — monorepo apps scaffolded (Next.js app, NestJS app),
   Postgres wired, Docker images built for real, auth
   foundation, `packages/api-client`, `packages/ui` base.
3. **Parallel features** — Backend, Frontend, Workers, Integrations,
   Analytics, AI Assistant AIs work concurrently against the stable
   contracts from phases 1–2.
4. **Integration** — modules combined; contracts re-verified against
   actual usage.
5. **QA** — unit, integration, E2E, security, build, Docker, and
   migration verification by QA/DevOps AI.

## 8. Restrictions (§45 of the brief, restated for reference)

No agent creates an alternative tech stack, a second backend/database/API,
a duplicate `Task`/`Project` model, duplicate authentication,
browser-only persistent reminders, primary storage in `localStorage`,
frontend-exposed API keys, fake analytics, an external SDK embedded
outside its owning module, or a silent change to API/database contracts.

## 9. Phase 1 environment note (resolved)

The Phase 1 baseline was produced in a sandbox that could not download Prisma's
engines, so the schema was only checked statically at the time. That gap is closed:
the schema has been validated and migrated against a real PostgreSQL, and CI now
applies every migration to an empty database on each push (see below).

## 10. UI languages (i18n)

The web app ships Russian (default), English and Uzbek. Everything lives in
`apps/web/src/lib/i18n/`:

- `messages.ts` — the catalogues. Russian is the source of truth: its keys define
  `MessageKey`, and every other locale must provide exactly the same keys
  (TypeScript enforces this, and `i18n.test.tsx` re-checks it).
- `index.tsx` — `I18nProvider` / `useI18n()` (`t(key, params)`, `locale`,
  `setLocale`, `dateLocale`).
- `apps/web/src/components/language-switcher.tsx` — the selector in the sidebar and
  on the auth pages.

The choice is stored in the `myday_locale` cookie so the root layout can render the
correct `<html lang>` and localized metadata on the server; switching also updates
`document.documentElement.lang` immediately. Every API request carries that language in
`Accept-Language` (`apps/web/src/lib/api.ts`): the API writes the mails that a request
causes in it (`apps/api/src/mail/mail-text.ts`).

To add a language: add an entry to `LOCALES`, add a catalogue with the same keys as
`ru`, add its mails to `mail-text.ts`, and use `dateLocaleOf(locale)` for any `Intl` formatting. Components outside
the provider fall back to Russian, so unit tests keep working without a wrapper.

## Quality checks (local and CI)

The same commands run locally and in GitHub Actions (`.github/workflows/ci.yml`):

```bash
pnpm install          # also runs `prisma generate` via the root postinstall script
pnpm lint             # ESLint: apps/api and apps/web
pnpm typecheck        # tsc in every package
pnpm test             # Vitest (apps/api and apps/web)
pnpm build            # nest build + next build
```

A second CI job starts an empty Postgres, applies every migration, and fails if
`prisma/schema.prisma` contains changes that no migration covers. When you edit the
schema, run `pnpm db:migrate` and commit the generated migration folder.

The web app bundles Inter locally through `next/font/local`, so `next build` does not
need network access for fonts.
