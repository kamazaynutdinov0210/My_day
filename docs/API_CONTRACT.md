# API Contract

Status: **Phase 1 baseline** — endpoints below define the MVP surface
(§47 of the project brief). Backend AI implements against this; any
deviation follows `docs/ARCHITECTURE.md` §"Changing the contract."

Base path: `/api`. All request/response bodies are JSON. All timestamps on
the wire are ISO-8601 UTC strings (`IsoDateTime` in `packages/types`).

## 1. Response envelope

Every endpoint returns one of the two shapes below
(`ApiResponse<T>` in `packages/types/src/common.ts`). No module defines a
different shape.

**Success**
```json
{
  "success": true,
  "data": { "...": "..." },
  "meta": {
    "pagination": { "page": 1, "pageSize": 20, "totalItems": 42, "totalPages": 3 },
    "requestId": "..."
  }
}
```
`meta` and `meta.pagination` are present only where relevant (list endpoints).

**Error**
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable summary",
    "details": [{ "field": "title", "message": "must not be empty" }]
  }
}
```

Standard `error.code` values: `VALIDATION_ERROR`, `UNAUTHORIZED`,
`FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`.
HTTP status codes follow convention (400, 401, 403, 404, 409, 429, 500)
and always pair with the matching `error.code`.

## 2. Pagination

List endpoints accept `?page=1&pageSize=20` (`PaginationParams`) and return
`meta.pagination` (`PaginationMeta`). Defaults: `page=1`, `pageSize=20`,
max `pageSize=100`.

## 3. Identifiers and timestamps

All resource IDs are opaque `cuid` strings (`EntityId`). All
`createdAt`/`updatedAt`/date-time fields are `IsoDateTime`.

## 4. Authentication

Session-based, HTTP-only secure cookie (`docs/ARCHITECTURE.md` §2, §29 of
the brief). No endpoint accepts or returns a bearer token in the JSON body.

```
POST   /api/auth/register        { AuthRegisterInput }        → AuthSessionResult
POST   /api/auth/login           { AuthLoginInput }            → AuthSessionResult
POST   /api/auth/google          { GoogleAuthInput }          → AuthSessionResult
POST   /api/auth/forgot-password { ForgotPasswordInput }      → { success: true, message: string }
POST   /api/auth/reset-password  { ResetPasswordInput }       → { success: true, message: string }
GET    /api/auth/verify-reset-token ?token=string              → { success: true, valid: boolean }
GET    /api/auth/verify-email    ?token=string                 → { success: true, data: { message: string } }
POST   /api/auth/resend-verification –                         → { success: true, data: { message: string } }
POST   /api/auth/logout          –                              → { success: true, data: null }
GET    /api/auth/me              –                              → User
```

### 4.1 Passwords

Hashed with **argon2id** (library: `argon2`). Plaintext passwords are never
logged, stored, or returned. Minimum length 10 characters, validated at the
API boundary.

### 4.2 Google sign-in (ID token)

`POST /api/auth/google` accepts exactly `{ "credential": "<Google ID token JWT>" }`
(`GoogleAuthInput`). The token is verified with Google (signature, `aud` =
`GOOGLE_CLIENT_ID`, `iss`, `exp`, `email_verified`). Anything else — missing
credential, unsigned token, wrong audience, expired token, `email_verified=false`
— is rejected with `401` and no session is issued.

When `GOOGLE_CLIENT_ID` is not configured the endpoint answers `503` with
`error.code = "SERVICE_UNAVAILABLE"`; the web client hides the button in that
case. A verified Google identity is linked to the user record via
`OAuthAccount.providerUserId = payload.sub` only; it never derives a user from
an email that is not verified by Google.

### 4.2 Session cookie

| Property | Value |
|---|---|
| Name | `my_day_session` |
| Content | Opaque random token; only its hash is stored in `Session.tokenHash` |
| Flags | `HttpOnly`, `Secure` (production), `SameSite=Strict`, `Path=/` |
| Lifetime | 30 days; expired or `revokedAt` sessions are rejected |
| Logout | Sets `Session.revokedAt` and clears the cookies |

The web app and the API are served from one origin (Next.js proxies `/api`),
which is why `SameSite=Strict` works.

### 4.3 CSRF protection

Double-submit pattern with a stateless token. On register and login the API
sets a **readable** (not `HttpOnly`) cookie `my_day_csrf` whose value is an
HMAC of the session token keyed by `CSRF_SECRET`. The client must copy that
value into the `X-CSRF-Token` header on every `POST`, `PATCH`, `PUT` and
`DELETE` except register and login. A missing or mismatched token returns
`403` with `error.code = "FORBIDDEN"`. `GET` requests and inbound provider
webhooks (verified by signature instead, see `docs/INTEGRATIONS.md`) are
exempt. There is no separate token endpoint.

### 4.4 Confirming the email address, and mails

Registration queues a mail with a link to `/verify-email` that works once and
for 24 hours. `User.emailVerified` tells the signed-in person whether that was
done. `POST /api/auth/resend-verification` sends a new link (session and CSRF
token required, 5 per minute); it answers `409 CONFLICT` when the address is
confirmed already.

Mails that a request causes (confirm the address, reset the password) are
written in the first language of its `Accept-Language` header that the app has
(`en`, `ru`, `uz`), otherwise in English. The web app sends the language of the
page. The language is not stored. `User.locale` cannot be used for this yet: no
client sets it, so it is `en` for everybody.

## 5. Users

```
GET    /api/users/me                                            → { success: true, data: User }
PATCH  /api/users/me              { UpdateUserSettingsInput }   → { success: true, data: User }
GET    /api/users/me/export                                        → { success: true, data: UserDataExport }
DELETE /api/users/me             { DeleteAccountInput }        → { success: true, data: null }
GET    /api/users/me/sessions                                        → UserSession[]
DELETE /api/users/me/sessions                       (revoke all but current) → { success: true, data: null }
DELETE /api/users/me/sessions/:id                  (revoke one)         → { success: true, data: null }
POST   /api/users/me/password            { ChangePasswordInput } → { success: true, data: null }
```

- `UpdateUserSettingsInput` accepts optional `name`, `timezone` (IANA, validated
  with `@IsIanaTimeZone`), `locale` and `themePreference`.
- `GET /api/users/me/export` returns the full personal dataset (tasks, projects,
  events, notes, reminders, notifications, tags, activity, integrations,
  messages/emails, briefings, time entries, sessions, OAuth links) with credential
  material (hashes, tokens, OAuth secrets) excluded; sessions are returned with
  token hashes stripped.
- `DELETE /api/users/me` requires `{ "password": "..." }` for password accounts or
  `{ "confirm": "DELETE" }` for Google-only accounts; the request is throttled
  (5/min).
- `UserSession.userAgent` is a short name made from the `User-Agent` header at
  sign-in, such as `Chrome, Windows`; the header itself is not stored. It is
  `null` for clients without such a name and for sign-ins from before it was
  saved. `ipAddress` is never filled.
- Sessions: list with per-session `current` flag; `DELETE
  /sessions/:id` revokes one session; `DELETE /sessions` revokes every session
  except the one referenced by the current cookie.

## 6. Tasks

```
GET    /api/tasks                 ?TaskFilterParams + pagination → Task[]
POST   /api/tasks                 { CreateTaskInput }             → Task
GET    /api/tasks/:id                                             → Task
PATCH  /api/tasks/:id             { UpdateTaskInput }              → Task
DELETE /api/tasks/:id                                              → { success: true, data: null }
POST   /api/tasks/:id/complete                                    → Task
GET    /api/tasks/:id/comments                                    → TaskComment[]
POST   /api/tasks/:id/comments    { body: string }                → TaskComment
```

## 7. Projects

```
GET    /api/projects              ?ProjectFilterParams + pagination → Project[]
POST   /api/projects              { CreateProjectInput }             → Project
GET    /api/projects/:id                                              → Project
PATCH  /api/projects/:id          { UpdateProjectInput }              → Project
DELETE /api/projects/:id                                              → { success: true, data: null }
GET    /api/projects/:id/tasks    ?TaskFilterParams + pagination     → Task[]
```
`Project.progressPercent` is always computed server-side from related
Task rows at read time — never accepted as client input.

## 8. Calendar

```
GET    /api/calendar/events       ?CalendarEventFilterParams          → CalendarEvent[]
POST   /api/calendar/events       { CreateCalendarEventInput }        → CalendarEvent
GET    /api/calendar/events/:id                                        → CalendarEvent
PATCH  /api/calendar/events/:id   { UpdateCalendarEventInput }        → CalendarEvent
DELETE /api/calendar/events/:id                                        → { success: true, data: null }
```
`from`/`to` are required on the list endpoint (bounded range query).

## 9. Notes

```
GET    /api/notes                 ?NoteFilterParams + pagination → Note[]
POST   /api/notes                 { CreateNoteInput }             → Note
GET    /api/notes/:id                                              → Note
PATCH  /api/notes/:id             { UpdateNoteInput }              → Note
DELETE /api/notes/:id                                              → { success: true, data: null }
```

## 10. Reminders

```
GET    /api/reminders             ?status,taskId,eventId + pagination → Reminder[]
POST   /api/reminders             { CreateReminderInput }              → Reminder
PATCH  /api/reminders/:id         { UpdateReminderInput }              → Reminder
DELETE /api/reminders/:id                                               → { success: true, data: null }
```
Creating/updating a reminder enqueues/reschedules the corresponding BullMQ
job (`docs/EVENTS.md`) in the same request — never relies on client-side
timers.

## 11. Notifications

```
GET    /api/notifications         ?NotificationFilterParams + pagination → Notification[]
GET    /api/notifications/unread-count                                     → { count: number }
POST   /api/notifications/:id/read                                        → Notification
POST   /api/notifications/read-all                                        → { success: true, data: null }
```

## 12. Tags

```
GET    /api/tags                                                 → Tag[]
POST   /api/tags                  { CreateTagInput }             → Tag
DELETE /api/tags/:id                                              → { success: true, data: null }
```
Tags are shared by tasks and notes: `CreateTaskInput`/`UpdateTaskInput` and
`CreateNoteInput`/`UpdateNoteInput` accept `tagIds`, `TaskFilterParams` and
`NoteFilterParams` accept `tagIds` for filtering, and `Task`/`Note` responses
include the assigned `tagIds`. Multi-value `tagIds` filters match rows carrying
_any_ of the given tags (OR), not all of them.

`CreateNoteInput` accepts an optional `id` (a cuid chosen by the client). If the
user already has a note with that id, `POST /api/notes` brings that note up to
date instead of adding a second one; what the request leaves out is cleared.

## 13. Activity log

```
GET    /api/activity              ?ActivityLogFilterParams + pagination → ActivityLogEntry[]
```
Read-only; entries are written internally by services, never by direct
client POST.

## 14. Search

```
GET    /api/search?q=...          → {
  tasks: Task[]; projects: Project[]; events: CalendarEvent[];
  notes: Note[]; messages: Message[]; emails: EmailMessage[];
}
```
MVP is substring/full-text search over PostgreSQL columns. Semantic/AI
search is a documented future extension (§13, §26 of the brief), added as
a new endpoint version, not a silent change to this one.

## 15. Messages / Email

```
GET    /api/messages              ?MessageFilterParams + pagination   → Message[]
POST   /api/messages/:id/read                                          → Message
GET    /api/emails                ?EmailFilterParams + pagination     → EmailMessage[]
POST   /api/emails/:id/read                                            → EmailMessage
```
Populated by sync jobs (`docs/EVENTS.md`), never created directly by the
frontend.

## 16. Daily briefing

```
GET    /api/briefing/today                                             → DailyBriefing
POST   /api/briefing/generate     { DailyBriefingGenerateRequest }    → DailyBriefing
```

## 17. Time tracking

```
GET    /api/time-entries          ?taskId,from,to + pagination        → TimeEntry[]
POST   /api/time-entries          { CreateTimeEntryInput }             → TimeEntry
POST   /api/time-entries/:id/stop                                     → TimeEntry
```

## 18. Analytics

```
GET    /api/analytics/overview    ?AnalyticsQueryParams                → AnalyticsOverview
```
Every figure returned is computed from real `Task`/`CalendarEvent`/
`TimeEntry`/`AnalyticsSnapshot` rows — no decorative or hardcoded numbers
(§20, §37 of the brief).

The server reads `from` and `to` (ISO instants, `to` not included, at most
366 days apart, otherwise 400); without them it takes the last seven days.
`trend` has one row per calendar day of that range in the user's timezone, and
`tasksCompleted` and `focusMinutes` are the sums of its rows. A session over
midnight is split between its days and a running one counts up to now.
`scheduledMinutes` and `meetingMinutes` include repeats and leave out events of
24 hours and longer. `tasksOverdue` and the habit figures describe the present
moment, whatever the range.

## 19. Integrations

External integrations are disabled by default (`FEATURE_INTEGRATIONS=false`).

```
GET    /api/integrations                                               → IntegrationCatalogEntry[]
GET    /api/integrations/accounts                                      → IntegrationAccount[]
POST   /api/integrations/:provider/connect   { ConnectIntegrationInput } → IntegrationAccount
POST   /api/integrations/:provider/disconnect                          → { success: true, data: null }
```

`POST /api/integrations/:provider/connect` returns `501 Not Implemented` unless
the `FEATURE_INTEGRATIONS` flag is enabled; the webhook route is not mounted in
that mode. Real OAuth/webhook flows are tracked as a separate feature (see
`docs/INTEGRATIONS.md` and README «Known limitations»).

## 20. AI

```
GET    /api/ai/config                                                  → AIProviderStatus (never the key)
POST   /api/ai/chat               { AIChatRequest }                    → AIChatResponse
POST   /api/ai/actions/confirm    { AIConfirmActionRequest }           → Task | CalendarEvent | Reminder | Habit
POST   /api/ai/summarize          { AISummarizeRequest }               → AIResponse
```
`AIProposedAction` from `/api/ai/chat` is never auto-applied; the client
must call `/api/ai/actions/confirm` with `confirmed: true` (§23 of the
brief).

## 21. Health

```
GET    /api/health                → { status: "ok" | "error", db: "ok" | "error" }
```
Used by Docker health checks (`docker-compose.yml`).

## 22. Rate limiting

All mutating endpoints (`POST`/`PATCH`/`DELETE`) are subject to per-user
rate limiting (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` in `.env.example`).
Exceeding the limit returns `429` with `error.code = "RATE_LIMITED"`.

## 23. OpenAPI/Swagger

`apps/api` exposes live Swagger UI at `/api/docs` and a machine-readable
spec at `/api/docs-json`, generated from NestJS decorators, kept in sync
with this document by Backend AI as endpoints are implemented.

## 24. Habits

All endpoints require a session (`SessionAuthGuard`); mutations also require
CSRF (`CsrfGuard`). Every habit is user-scoped: accessing another user's
habit returns `404`. Request bodies are validated with class-validator
(`whitelist`, `forbidNonWhitelisted`).

| Method & path | Purpose |
|---|---|
| `GET /habits?includeArchived=true` | List the user's habits ordered by `position`, `createdAt`. Archived excluded unless requested. |
| `POST /habits` | Create a habit. Body: `name` (1–80 chars, required), `icon`, `color`, `scheduleDays` (`Int[]` 0–6, empty = every day), `reminderTime` (`HH:mm` or null), `position`, `startDate` (ISO date-time, defaults to now). Max 50 active habits per user (`400` beyond). |
| `PATCH /habits/:id` | Partial update; `archivedAt` set/unset archives/restores. |
| `DELETE /habits/:id` | Hard-delete the habit and its logs. |
| `PATCH /habits/reorder` | Body `{ orderedIds: string[] }` — must be exactly the user's habit ids; positions are rewritten. |
| `PUT /habits/:id/logs/:date` | Upsert a log for `date` (`YYYY-MM-DD`). Body: `status` (`COMPLETED` \| `SKIPPED`), optional `note`. Rejects dates before `startDate` and `COMPLETED` for future dates (`400`). Idempotent. |
| `DELETE /habits/:id/logs/:date` | Clear the log for that date; returns `{ deleted: boolean }`. |
| `GET /habits/matrix?month=YYYY-MM` | Monthly matrix: `habits`, per-day aggregates (`scheduled`, `completed`, `completionRate`), derived cells, and `perHabit` stats. |
| `GET /habits/stats?month=YYYY-MM` | Monthly stats: `overallCompletionRate`, `weekly` buckets (Mon–Sun), `daily` series, `topHabits` / `needsAttention` (top 5 each), `streaks` per habit. |

**Cell derivation (server-side, never stored).** Only `COMPLETED` and
`SKIPPED` are persisted (`HabitLog`). Each matrix cell is derived from the
habit's `scheduleDays` + `startDate` and "today" in the user's timezone:
`COMPLETED` (logged completed), `MISSED` (past, scheduled, not done),
`DUE_TODAY` (today, scheduled, not done), `UPCOMING` (future, scheduled),
`NOT_SCHEDULED` (weekday not in schedule, before `startDate`, or that day
not scheduled).

**Streaks & completion.** Streak = consecutive scheduled days completed;
non-scheduled days are transparent and `SKIPPED` does not break a streak.
Completion rate = `completed / scheduled` (all scheduled days in the month,
including future days), `null` when nothing is scheduled.

**Entries created.** `ActivityLog(HABIT_CREATED | HABIT_UPDATED | HABIT_DELETED)`
on mutations (`EntityType.HABIT`). A habit with a `reminderTime` gets one
`REMINDER`-type in-app `Notification` (`entityType=HABIT`) on every scheduled
day, when that time comes in the user's timezone, unless the day already has
a log (`COMPLETED` or `SKIPPED`). Saving a habit creates none. See
`docs/EVENTS.md` §1. Habits and their logs are included in
`GET /users/me/export` and cascade-deleted with the user. The AI confirm
flow accepts `{ type: "create_habit", input: CreateHabitInput }` and
re-validates through `CreateHabitDto`. Analytics overview gains additive
`habitsActive`, `habitsCompletedToday`, `habitCompletionRate` fields and the
daily snapshot gains `habitsCompleted`.
