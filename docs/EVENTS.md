# Events / Background Jobs

Status: **Phase 1 baseline**. Owned structurally by AI #1 (Architect);
implemented by AI #4 (Workers). Payload types live in
`packages/types/src/events.ts` and are shared by producers (`apps/api`)
and consumers (`workers/*`) — no queue may use an ad hoc, undocumented
payload shape.

## 1. Durable jobs, no in-memory timers

All scheduled and background work — reminders, notifications, recurring
task/event generation, the morning briefing, external sync, webhook
processing, and analytics aggregation — must survive an `apps/api` or
`workers/*` restart, per §15 of the brief. `setTimeout`/`setInterval` is
never an acceptable substitute anywhere in this codebase (§14, §45).

Implemented baseline (reminders): the due-work queue *is* the `reminders`
table. `workers/reminders` polls every 30s, claims up to 100 due rows in a
single statement with `FOR UPDATE SKIP LOCKED`, marks them `PROCESSING`,
delivers the in-app notification (and email when the channel is `EMAIL`),
then sets `SENT`/`sentAt` — or returns the row to `SCHEDULED` on failure so
the next poll retries it. This needs PostgreSQL only, so `docker-compose.yml`
runs no Redis service. The per-queue BullMQ split below is the target shape
for the domains that are still unimplemented; introducing it means adding
Redis back to the compose stack in the same change.

Habit reminders follow the same rule without a table of their own: the
`habits` row says when a note is due, and the note itself says that it was
given. `HabitRemindersService` in `apps/api` looks once at start and then
every 30s, and writes the note under the id
`habit-<habitId>-<yyyy-mm-dd>-<HHmm>` (day and time in the user's timezone).
A restart, a computer that slept or a second API instance can therefore
neither lose a note nor write it twice. A note that was missed comes later
the same day, never on a later day.

## 2. Queues

**Implementation status:** only `reminders.due` and the habit reminders have
working background delivery today, and neither is a queue: both poll the
database (§1). Every other row in the table below is the target
design for a domain that has not been built yet: nothing in the current
codebase produces or consumes those jobs. Treat the table as the contract to
implement against, not as a description of running infrastructure.

| Queue name | Worker | Payload type | Producer |
|---|---|---|---|
| `reminders.due` | `workers/reminders` | `ReminderDueJobPayload` | `apps/api` (on reminder create/update, schedules a delayed job for `remindAt`) |
| `notifications.dispatch` | `workers/notifications` | `NotificationDispatchJobPayload` | `apps/api` services (on any event that creates a `Notification` row) |
| `tasks.recurring.generate` | `workers/reminders` (shares recurrence logic) | `RecurringTaskGenerateJobPayload` | scheduled repeat job, one per recurring `Task` |
| `events.recurring.generate` | `workers/reminders` | `RecurringEventGenerateJobPayload` | scheduled repeat job, one per recurring `CalendarEvent` |
| `briefing.morning` | `workers/reminders` (briefing sub-processor) | `MorningBriefingJobPayload` | daily cron-style repeatable job per user, at the user's local morning time in their `timezone` |
| `integrations.sync` | `workers/synchronization` | `IntegrationSyncJobPayload` | scheduled poll per connected `IntegrationAccount`, plus on-demand after `connect` |
| `integrations.webhook` | `workers/synchronization` | `WebhookProcessJobPayload` | `apps/api` webhook controllers enqueue immediately, verify + process async |
| `analytics.aggregate` | `workers/analytics` | `AnalyticsAggregateJobPayload` | scheduled job per user per period (day rollup nightly, week/month rollups on schedule) |
| `ai.background` | `workers/analytics` or a future `workers/ai` split | `AIBackgroundJobPayload` | `apps/api` AI module, for non-interactive AI work (AI-generated briefing text, note summarization, productivity analysis) |

## 3. Job conventions

Applies to the BullMQ target design in §2, and to the shipped
`workers/reminders` poller where a bullet has an obvious counterpart.

- **Idempotency**: any job whose effect can be double-triggered (sync,
  webhook processing, recurring generation) must be safe to run twice —
  enforced via the `@@unique` constraints in `prisma/schema.prisma`
  (`Message`, `EmailMessage`) or an explicit existence check before
  create.
- **Retries/backoff**: all queues are configured with BullMQ's exponential
  backoff and a bounded `attempts` count; jobs that exhaust retries land
  in the queue's failed set rather than being silently dropped.
- **Logging**: every processor logs job id, queue name, and outcome
  (success/failure/retry) so failures are traceable without opening Redis
  directly.
- **Cancellation**: with the shipped poller there is nothing to cancel — a
  reminder is due only while its row is `SCHEDULED` with `remindAt <= now()`, so
  editing `remindAt` reschedules it, any other status makes the worker skip it,
  and deleting the row removes the work (`ON DELETE CASCADE`). The BullMQ
  target keeps the equivalent guarantee through stored job ids.

## 4. Domain event → side effect map

| Trigger | Immediate DB write | Enqueued job(s) |
|---|---|---|
| `Task` created | `Task` row, `ActivityLog(TASK_CREATED)` | — |
| `Task` completed | `Task.status = COMPLETED`, `completedAt`, `ActivityLog(TASK_COMPLETED)` | `analytics.aggregate` (debounced) |
| `Reminder` created | `Reminder` row, `ActivityLog(REMINDER_CREATED)` | `reminders.due` (delayed until `remindAt`) |
| `Reminder` fires | `Reminder.status = SENT`, `sentAt` | `notifications.dispatch` |
| `CalendarEvent` created/moved | `CalendarEvent` row, `ActivityLog(EVENT_CREATED \| EVENT_MOVED)` | reschedule any linked `reminders.due` jobs |
| `IntegrationAccount` connected | `IntegrationAccount.status = CONNECTED`, `ActivityLog(INTEGRATION_CONNECTED)` | `integrations.sync` (immediate) |
| `Habit` created/updated | `Habit` row, `ActivityLog(HABIT_CREATED \| HABIT_UPDATED)` | — |
| `Habit.reminderTime` comes on a scheduled day without a `HabitLog` | in-app `Notification(REMINDER, entityType=HABIT)` | — (written by `HabitRemindersService`, §1; no worker job) |
| `Habit` deleted | `Habit` + its `HabitLog` rows removed, `ActivityLog(HABIT_DELETED)` | — |
| `HabitLog` upserted/cleared | `HabitLog` row (unique `(habitId, date)`); no activity entry | — (matrix/stats are computed live on read) |
| Provider webhook received | — (validated first) | `integrations.webhook` |
| Every morning per user | — | `briefing.morning` → writes `DailyBriefing` row → `notifications.dispatch` |
| Nightly | — | `analytics.aggregate` per active user for the prior day |

This table is illustrative of the contract, not exhaustive; Backend AI and
Workers AI extend it as features are implemented, updating this file in
the same change per `docs/ARCHITECTURE.md` §"Changing the contract."

## 5. Not yet in scope (documented, not built)

Real-time push (WebSocket/SSE) for notifications is not part of the MVP;
the frontend polls `/api/notifications/unread-count` via TanStack Query.
Adding push is an additive architecture change, not a Phase 1 concern.
