# My Day — Frontend Audit & Transformation Plan

> Audit performed before any code changes. Baseline: `pnpm --filter @my-day/web typecheck` ✅,
> `vitest` 37/37 ✅ (5 files). All findings below were verified against the source and API contracts.

## 1. Architecture inventory

| Layer | Reality in repo |
|---|---|
| Monorepo | pnpm + Turborepo. `apps/web` (Next.js 15, React 19, Tailwind 3.4), `apps/api` (NestJS 11 + Prisma + PostgreSQL), `packages/types`, `packages/api-client`, `packages/ui`, `workers/` (reminders, notifications, analytics, synchronization) |
| Web state | TanStack Query for server data, Zustand only for ephemeral UI state (`stores/ui.ts`, `stores/habits.ts`) |
| API access | Single typed client (`apps/web/src/lib/api.ts` → `@my-day/api-client`), session-cookie + CSRF header, `/api` rewrite to NestJS |
| i18n | 3 locales (ru = source of truth, en, uz) in `lib/i18n/messages.ts`. Dashboard, Tasks, Habits, Calendar, Shell and Auth use it; Analytics, AI, Notifications, Integrations, Projects, Reminders, Notes, Plans, Settings hardcode English strings (pre-existing inconsistency) |
| Charts | Recharts (habits trend chart only) |
| Fonts | Inter 400/600 via `@fontsource/inter`, loaded locally with `next/font/local` (no network dependency) |
| Tests | Vitest + Testing Library (tasks & habits pages), Playwright e2e incl. `a11y.spec.ts` (axe) |

**API surface (verified in `packages/api-client/src/client.ts` / Nest modules):**
tasks (CRUD + complete), projects (CRUD), calendar events (CRUD + per-occurrence overrides),
notes/tags (CRUD), reminders (CRUD), habits (CRUD + reorder + logs/matrix/stats),
notifications (list/read/read-all/unread-count), analytics overview (incl. `trend`, habit stats,
range presets), AI chat/confirm/summarize, daily briefing (today/generate),
global search (`/search` → tasks/projects/events/notes/messages/emails), time entries,
messages, emails, integrations (catalog/accounts/connect/disconnect), push subscriptions,
users (me/update/sessions/password/export/delete), auth (login/register/Google/TOTP/sudo/reset/verify).

## 2. Findings by severity

### Critical (functional integrity)
1. **Unicode glyphs / emoji as structural icons** — `app-shell.tsx` nav uses `☀️ ✓ ✿ ◈ ▦ ⏰ ⚙ ◎ ▲ ✦`; habits page uses `✎`, `✓` text glyphs. Violates UI UX Pro Max icon rules (inconsistent, font-dependent, unthemeable) and the transformation brief (Lucide).
2. **`api.search` is never called** — global search/backend search capability exists but is unreachable from the UI. No command palette, no breadcrumbs, no topbar.
3. **Integrations page misrepresents state** — it ignores `enabled` and the real `accounts()` endpoint, greys everything out with a generic "Coming soon", and the sidebar marks Integrations `ready: false` (disabled) even though the page works. Backend seed registers 13 providers with `enabled` flags; `connect` only records an auth code (no OAuth exchange), so an honest UI must show real per-provider status and never fake a connection flow.
4. **AI page drops errors and confirmation context** — `chatMut` errors are unhandled (page appears dead), the proposed action is shown as raw JSON, there is no way to dismiss it, and no conversation history.
5. **Analytics page ignores most of its data** — the API returns `trend[]`, habit stats and range presets; the page shows 4 numbers + project bars, with plain-text loading/error states and no chart.
6. **Inconsistent page containers** — Dashboard/Tasks/Habits/Settings have **no padding** (content flush to viewport edges via the shell), other pages use `p-4 md:p-8` with widths alternating `max-w-2xl/4xl/6xl`. No shared `PageHeader`/container system.

### High (UX / accessibility)
7. **Placeholder-only fields** in Settings (passwords, TOTP codes), Reminders, Notes and Projects inputs — screen-reader users get no field names.
8. **Destructive actions without confirmation** — Projects and Reminders delete instantly; Notes deletes instantly. (Tasks dialog and Calendar recurring-delete already do this correctly with inline confirm / `window.confirm`.)
9. **No toast/feedback system** — mutation success/failure is inconsistent: inline `<p>` messages, raw `String(error)` dumps (Projects/Analytics), or silence.
10. **Color-only meaning** — Plans tiles communicate status solely by color (`title` attribute only, not keyboard reachable); priority is text in Tasks (good) but inconsistent elsewhere.
11. **Calendar "Month" view is a list, not a month grid**; week view cells are acceptable but event chips are non-interactive divs with a `title` tooltip only.
12. **Sidebar is not collapsible on desktop**, mobile menu pushes content (no drawer/backdrop, no focus handling, no Escape-to-close), and active-nav state is the only orientation aid (no breadcrumbs).
13. **Loading/error states are plain text** ("Loading…", red paragraphs) on most non-i18n pages instead of skeletons + `StateMessage` with retry (pattern already proven in Dashboard/Tasks/Habits).
14. **Browser-locale date rendering** — Reminders uses `toLocaleString()` (device locale/TZ) instead of the user's timezone + i18n date locale used everywhere else.

### Medium (visual system)
15. **UI library is minimal** — `@my-day/ui` exports only `Button`, `Skeleton`, `Progress`, `StateMessage`. No Input/Label/Card/Badge/Dialog/Menu/Tooltip/Toast, so every page re-invents field and card classes (`rounded-xl border-line/50 bg-surface p-4` copy-pasted ~30×, radius 8/12px mixed randomly).
16. **Input styles are copy-pasted per page** with three different heights (h-9/h-10) and focus treatments.
17. **No elevation/shadow tokens** — cards rely on borders only; modals rely on backdrop. Acceptable, but undefined as a system.
18. **Hardcoded English pages** use `text-2xl` headings vs `text-3xl` on i18n pages; card paddings and gaps vary per page.
19. **Unused capabilities**: `api.briefing.today()`, `api.timeEntries`, `api.messages/emails` have no UI (documented, not silently dropped — see §4).

## 3. Design direction (UI UX Pro Max)

Generated with the skill (`--design-system`, query *"personal productivity task manager SaaS"*,
dials variance 3 / motion 3 / density 6, persisted to `design-system/my-day/MASTER.md`):

- **Style:** Minimalism & Swiss Style — clean, grid-based, high-contrast, essential. Matches the brief
  (Linear/Notion-class restraint) and the existing dark-first token system.
- **Motion:** subtle (200–250ms hovers, small fades). Implemented with CSS transitions + the existing
  `prefers-reduced-motion` guard instead of adding GSAP/Motion — the app is a tool, not a marketing
  page; this avoids a new runtime dependency for 6px fades.
- **Charts (domain search):** trend over time → line/area with direct series labels, never hue-only;
  KPI comparison → labelled progress/bullet bars. Applied to Analytics.
- **Focus (domain search):** visible focus ring on every control incl. inside modals; sticky bars must
  not obscure focus (scroll-padding). Applied to shell/dialogs.
- **React (domain search):** memoize row components, narrow effect deps. Applied where rows were edited.

**Verified deviation from generated output (documented, not silent):** the generator proposes a teal
(`#0D9488`) + orange palette and Plus Jakarta Sans. We keep the evolved existing identity — deep navy
neutrals + amber-gold accent, Inter — because (a) it is the product's existing brand equity, (b) habit/task
semantic colors already depend on it, (c) Inter is already self-hosted (no new font download/CSP surface),
and (d) the generated palette's `--color-on-primary: #000` on teal fails normal-text contrast. The
*structure* of the generated system (minimal style, token roles, type scale, effects, checklists) is
adopted; exact hues are adapted and contrast-verified per theme.

## 4. Scope decisions (honest boundaries)

- **Preserved untouched:** all API contracts, auth/session/CSRF flow, i18n keys, query keys, backend behavior.
- **No fake functionality:** Integrations shows real `enabled`/account status only; connect stays unavailable
  in UI because the backend has no OAuth exchange (it stores the code). Daily briefing, time entries and
  messages/emails UIs are **not** invented — they are recorded here as backend-ready future modules.
- **i18n:** new shell strings get keys in all 3 locales. Pre-existing hardcoded-English pages keep English
 copy (fixing 9 pages × 3 locales is a separate i18n pass; noted as remaining work).
- **Dependencies:** only `lucide-react` added (brief-mandated, tree-shaken SVG icons that replace glyph
  icons). No Radix/Motion/GSAP — native `<dialog>` + CSS cover the interaction model with less risk.
- **shadcn/ui:** `@my-day/ui` already follows the shadcn pattern (cva + cn). It is extended in that style
  (Input, Card, Badge, Dialog, DropdownMenu, Tooltip, Toast) rather than replaced.

## 5. Transformation plan

1. **Foundation:** refined design tokens (both themes), radius/shadow scale, shared `@my-day/ui` primitives,
   Lucide icon set, toast system, skip-link, standardized page container + header pattern.
2. **Shell:** collapsible icon-rail sidebar ↔ full sidebar, mobile drawer with backdrop, breadcrumbs,
   topbar with global search trigger (⌘K command palette backed by real `api.search` + navigation
   actions), notification bell with live unread count, user menu (Settings / Sign out).
3. **Pages:** Dashboard (stat strip + quick actions), Tasks (polish, tests preserved), Projects
   (real progress/description/priority/deadline + optional fields on create + delete confirm),
   Calendar (real month grid, premium week/agenda), Analytics (Recharts trend + presets + stat cards),
   AI (conversation history, honest suggestions, human-readable proposed action + dismiss, error state),
   Integrations (real status grid), Notifications (unread filter, priority, timestamps),
   Reminders (labels, TZ-correct dates, badges, delete confirm), Notes (labels, states, delete confirm),
   Plans (legend + non-color cues), Habits (icon polish only — logic/tests untouched),
   Settings (labels, section icons, same flows), Auth pages (visual harmonization only).
4. **Verification:** typecheck, lint, Vitest, production build, axe via Playwright e2e, dev-server
   screenshots (login + app pages) at desktop/mobile × light/dark where reachable without a database;
   limitations stated explicitly in the final report.

## 6. Results (implemented)

- **Foundation:** refined dark/light tokens (contrast-checked), `--shadow-card/pop/dialog` wired through
  Tailwind, `scroll-padding-top` for focus visibility under the sticky topbar, subtle pop/drawer/toast
  animations (all disabled under `prefers-reduced-motion`).
- **`@my-day/ui` extended** in its existing shadcn style: Card, Badge, Input/Textarea + `fieldClass`,
  native-`<dialog>` Dialog, accessible DropdownMenu (Escape/↑↓/outside-click, focus restore), Tooltip,
  Toast provider (mounted in `providers.tsx`), Button destructive/secondary/icon variants, `StateMessage`
  optional icon. Only new dependency: `lucide-react`.
- **Shell:** skip-link, collapsible sidebar (w-64 ↔ icon rail) with Lucide nav from a single `nav.ts`
  source, mobile drawer (backdrop/Escape/auto-close on route change), sticky topbar with breadcrumbs,
  ⌘K/Ctrl+K command palette backed by the real `/search` endpoint + navigation, notification bell with
  live unread count, working theme quick-toggle (`users.updateMe`), user dropdown (Settings/Sign out).
  New shell/dashboard strings added in ru/en/uz.
- **Pages:** Dashboard (stat strip, quick actions), Tasks (polish only — test-asserted texts/roles
  preserved), Projects (real progress %, status/priority badges, description/deadline, delete confirm),
  Calendar (real Monday-first month grid with today highlight, event chips, mobile dots, drag-and-drop
  reuse; week columns + agenda list; create form below the grid), Analytics (presets wired to the API,
  stat cards, Recharts dual-series trend with solid/dashed distinction + data-table fallback),
  AI Assistant (conversation history with `conversationId`, human-readable proposed-action card with
  confirm/dismiss, error bubbles), Integrations (real `enabled`/`accounts()` status only — no fake
  connect; disconnect wired), Notifications (unread filter, priority/type badges, TZ timestamps),
  Reminders (labels, TZ-correct times, inline edit, delete confirm), Notes (labels, tag chips with
  pressed state, updated timestamps, delete confirm), Plans (icon+label legend, accessible tile labels,
  progress bar, readable task list), Habits (icon/container polish only), Settings (standard container,
  aria-labels on password fields; all auth flows untouched), auth pages visually harmonized and
  localized (Forgot-password rebuilt on Input + Lucide with enumeration-safe behavior preserved;
  reset/verify pages use `useI18n()` and Lucide status icons instead of unicode glyphs).
- **Full i18n pass (follow-up completed):** the 9 previously hardcoded-English app pages (Projects,
  Analytics, AI, Integrations, Notifications, Reminders, Notes, Plans, Settings) plus the 3 public
  auth pages (Forgot-password, Reset-password, Verify-email) were rewired to `t()` with ~250 new
  message keys mirrored across ru/en/uz; all date formatting now uses the locale `dateLocale`
  (no hardcoded `en-GB`/browser-locale calls), and enum labels (project status, notification
  type/priority, reminder status/channel, integration status) resolve via namespaced keys so
  meaning is never carried by a raw enum or color alone. Page logic, queries, mutations, and
  test-asserted Russian default strings (Tasks/Habits) are unchanged.
- **Verification actually run (final tree, post-i18n):** `@my-day/ui` + `@my-day/web` typecheck ✅ ·
  ESLint ✅ · Vitest 37/37 ✅ (same as pre-change baseline, 5 files) · production build ✅ (all 17
  routes) · Playwright axe e2e 5 passed: `e2e/a11y.spec.ts` 3 passed (forgot/reset/verify pages, 0
  serious/critical; spec pins the `en` locale cookie since its heading locators assert English copy)
  and `e2e/real-api.spec.ts` 2 passed with `E2E_REAL_API=1` against the live NestJS API + PostgreSQL
  (login axe scan + full register → neutral notice → sign-in → create calendar event → week view
  flow, axe clean). The integrations catalog seed (`pnpm db:seed`) was verified directly in
  PostgreSQL: 13 providers present, all `enabled`, 0 connected accounts.
- **Screenshots:** `docs/screenshots/` (20 images: login, forgot-password, dashboard dark/light,
  tasks/plans populated with real data, calendar month grid desktop + mobile, analytics, AI,
  integrations empty state + populated post-seed dark/light `30`/`31`, projects EN light `32`,
  forgot-password RU dark `33`, command palette + live search, mobile dashboard/drawer, settings,
  habits). Two refinement cycles were driven by these screenshots (stat-label wrapping, analytics
  best-day, calendar grid-first layout).

### Remaining limitations (honest)

- No AI provider credentials in the local environment (`.env` provider keys are empty), so a live
  AI reply was not screenshot-verified; the chat/error/proposed-action UI is wired to the real
  endpoints and typechecks. Setting provider env vars and re-running against the live API is all
  that is needed to verify it end-to-end.
- Provider *connection* itself is not implemented in the backend (the integrations `connect`
  endpoint only stores the supplied auth code as `externalAccountId`; there is no OAuth token
  exchange), so the Integrations page intentionally exposes only real `enabled`/`accounts()`
  status and disconnect — it never fabricates a connected state.
- Backend-ready modules without UI by design (not invented): daily briefing, time entries,
  messages/emails.
