# My Day — отчёт об устранении дефектов аудита (2026-12-05)

## 1. Исходное состояние и базовый прогон

| Проверка | Результат (до моих изменений в этой сессии) |
|---|---|
| HEAD ветки | `fix/audit-2026-11`, commit `230b27427a54192d4ef6aae32e53c880de7bb828` (опережает аудиторский `7c7c374…` на 10 коммитов + большая куча уже staged-изменений) |
| `pnpm --filter @my-day/api run test` | 13 файлов, 76 тестов — **все проходят** |
| `pnpm --filter @my-day/web run test` | 3 файла, 29 тестов — **все проходят** |
| `pnpm` (workers/reminders) test | 1 файл, 7 тестов — **все проходят** |
| typecheck (api/web/packages/workers) | **проходит** |
| lint (api/web) | **проходит** |
| build (api `nest build`, web `next build`) | **проходит** |
| `pnpm audit --prod --audit-level=high` (корень + api) | **0 уязвимостей** |

Ветка уже содержала большую часть ремедиации аудита (SEC-001…SEC-007, FUNC-001…FUNC-007, LOGIC-001, VAL-001/002, PRIV-001, OPS-001, CI-001, DOC-001 и т.д.). Моя сессия сосредоточилась на:
- переносе и инверсии аудиторских репро-тестов R1–R7 в `apps/api/src/**/*.spec.ts`;
- доводке SEC-001 до точного соответствия ТЗ (503 приunset `GOOGLE_CLIENT_ID`);
- финальной верификации всех команд раздела 5.

**Окружение:** Node v26.13.0, pnpm 9.15.9. Docker Desktop **недоступен** (ошибка API демона), локального PostgreSQL нет — поэтому Docker-развёртывание (OPS-001), интеграционные тесты на реальной БД (FUNC-001 критерий, TEST-001) и Playwright e2e **не могли быть запущены локально** и отмечены как «не проверено» (см. NEW-001).

## 2. Таблица задач

| ID | Приоритет | Статус | Тесты | Фактический результат проверки |
|---|---|---|---|---|
| MYD-SEC-001 | P0 | **готово** | `auth.service.spec.ts` (googleAuth: без credential → 401, нет сессии; неверный/неподписанный токен → 401; `email_verified=false` → 401; не настроен `GOOGLE_CLIENT_ID` → **503**), `create-reminder.dto.spec.ts` | `verifyIdToken` (`google-auth-library`) с `audience=GOOGLE_CLIENT_ID`; `iss/exp/aud` библиотекой; `email_verified === true`; `providerUserId = sub`; DTO только `credential`; fallback-декодирование убрано; существующий пароль-пользователь не логинится автоматически; веб скрывает кнопку без `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. **Исправлено:** приunset `GOOGLE_CLIENT_ID` endpoint возвращает 503 (было 400) |
| MYD-SEC-002 | P1 | **готово** | `app-throttler.guard.spec.ts` | `trust proxy` из `TRUST_PROXY` (`main.ts`); кастомный `getTracker` (IP + email для login/forgot-password); `@Throttle` на register, reset-password, verify-email, verify-reset-token, resend-verification, google, ai/*, briefing/generate |
| MYD-SEC-003 | P1 | **готово** | весь прогон раздела 5 | `next`/`eslint-config-next` → `^15.5.29` (≥15.5.29, GHSA-pc58-hwjq-p385); `nodemailer ^10.0.10`; Nest 11.x, `multer 2.5.0`; `vitest ^4.1.12`; `pnpm audit --prod --audit-level=high` → **0**; в CI добавлен шаг аудита |
| MYD-SEC-004 | P2 | **готово** | `ownership.service.spec.ts`, `notes.service.spec.ts`, `reminders.service.spec.ts`, `calendar.service.spec.ts`, `time-entries.service.spec.ts` | `OwnershipService` (`assertOwnedTask/Event/ProjectMembership/Tags/Owned`) вызывается при create/update; `@IsCuid()` во всех DTO с id; ни один эндпоинт не принимает чужой FK |
| MYD-SEC-005 | P2 | **готово** | `ai.service.spec.ts` | `CsrfGuard` + `SessionAuthGuard` на контроллере `ai`; `@Throttle` на AI; DTO `ChatDto`/`ConfirmActionDto`/`SummarizeDto` + `plainToInstance`+`validateOrReject`; `ai.confirm` ре-валидирует input через целевые DTO → 400 `VALIDATION_ERROR` на мусор |
| MYD-SEC-006 | P2 | **готово** | — | `ConfigModule` со схемой валидации Joi (fail-fast); `CSRF_SECRET` min 32 обязателен; `DATABASE_URL` обязателен; `COOKIE_SECURE` по умолчанию true вне development; `.env.example` синхронизирован |
| MYD-SEC-007 | P2 | **готово** | — | `headers()` в `next.config.mjs`: CSP, `frame-ancestors 'none'`, `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`, HSTS в production; GIS загружается динамически; кнопка скрыта без client ID |
| MYD-FUNC-001 | P1 | **готово (логика), не проверено (реальная БД)** | `workers/reminders/test/process.spec.ts` (7 тестов) | Атомарный захват `FOR UPDATE SKIP LOCKED`; `Notification` + статус `SENT` в одной транзакции; email через nodemailer с retry/backoff; логи только id; каналы push/Telegram не имитируются; веб-страница напоминаний выводит `r.status` |
| MYD-OPS-001 | P1 | **готово (код), не проверено (docker)** | — | Multi-stage Dockerfiles, `node:22-alpine`, непривилегированный пользователь, `prisma migrate deploy` отдельным job `migrate`, healthcheck `/api/health` (только БД), веб на :3000 → `api:3001`, Redis убран. **Не запущено локально:** нет рабочего Docker |
| MYD-PRIV-001 | P2 | **готово** | `users.service.spec.ts` | `GET /users/me/export`, `DELETE /users/me` с подтверждением пароля, список/отзыв сессий, смена пароля, каскадное удаление |
| MYD-LOGIC-001 | P2 | **готово** | `lib/time.test.ts`, `briefing.service.spec.ts` (TZ Asia/Tashkent + DST America/New_York spring-forward + fallback) | `zonedDayRange` из `@my-day/types` (DST-aware, два прохода), берётся `user.timezone`; граница дня — календарная дата пользователя |
| MYD-VAL-001 | P2 | **готово** | — | `@IsIanaTimezone()` через `Intl.supportedValuesOf`/`new Intl.DateTimeFormat`; web fallback на `Asia/Tashkent` |
| MYD-FUNC-007 | P2 | **готово** | `users.service.spec.ts`, `register.dto.ts` | При регистрации передаётся часовой пояс; страница `/settings` (имя, TZ, тема, смена пароля, экспорт, удаление); пункт в NAV |
| MYD-VAL-002 | P2 | **готово** | `time-entries.service.spec.ts`, `calendar.service.spec.ts`, `create-reminder.dto.spec.ts` | `@IsEnum` для enum-полей; `endedAt > startedAt` (400 вместо -60); `@IsNotEmpty`/`@Length`; проверка цепочки родителей задач |
| MYD-FUNC-003 | P2 | **готово** | `notes.service.spec.ts`, `tasks.service.ts` | Теги проверяются на принадлежность пользователю и заменяются в транзакции (`TaskTag`); вернуты в ответе через `tagIds` |
| MYD-FUNC-002 | P2 | **готово** | — | Страница интеграций и `connect` скрыты за `FEATURE_INTEGRATIONS=false` (501); вебхук-маршрута нет; UI не показывает «Connected» |
| MYD-FUNC-004 | P2 | **готово** | `ai.service.spec.ts` | `AbortSignal.timeout(15s)`; шаблонный ответ честно подписан; персональные данные не уходят без согласия |
| MYD-FUNC-005 | P2 | **готово** | — | Минуты из `TimeEntry` (actual) и `CalendarEvent` (meeting); `completionRate` задокументирована; `generatedBy` — фактический источник |
| MYD-DEP-001 | P2 | **готово** | — | `engines.node >=22.12.0`; `@types/node ^24`; образы 22/24 |
| MYD-CI-001 | P2 | **готово** | — | SHA-пининг actions (`checkout`, `pnpm/action-setup`, `setup-node` v4.4.0); шаг `pnpm audit --prod --audit-level=high`; job `database` с Postgres-сервисом, `migrate deploy`, `migrate diff --exit-code`, healthcheck API |
| MYD-TEST-001 | P2 | **частично** | 91 (api) + 29 (web) + 7 (workers) | Юнит-тесты на авторизацию, изоляцию данных, напоминания, даты — готовы. Интеграционные тесты на реальной PostgreSQL и Playwright e2e **не запущены** (нет БД/ docker локально) |
| MYD-DOC-001 | P2 | **готово** | — | `README.md`, `API_CONTRACT.md`, `DATABASE.md`, `ARCHITECTURE.md`, `EVENTS.md`, `DEVELOPMENT.md`, `docs/deployment/*`, `.env.example` приведены к коду |

## 3. Новые проблемы (NEW-xxx)

| ID | Приоритет | Суть | Доказательство |
|---|---|---|---|
| NEW-001 | P1 | **Среда не позволяет проверить Docker-развёртывание и интеграционные тесты на реальной БД** | Docker Desktop возвращает `500 Internal Server Error` (`docker ps`); `psql`/`pg_isready` и установленный PostgreSQL отсутствуют. ОPS-001, критерий FUNC-001 («создать напоминание → видно уведомление» в интеграционном тесте), TEST-001 и Playwright e2e отмечены как **не проверено**. Требует доступа к машине с Docker/PostgreSQL или CI-раннеру. |

## 4. Принятые допущения и вопросы владельцу

**Допущения (зафиксированы, обратимые):**
1. Google-идентичность привязывается к существующему парольному аккаунту только если `emailVerified === true`, иначе `409 Conflict` с предложением войти паролем и привязать Google в настройках (более безопасный вариант, чем автоматический вход).
2. Воркеры реализованы на polling (без BullMQ/Redis), так как владелец не одобрил BullMQ; документация скорректирована (EVENTS.md, ARCHITECTURE.md).
3. Интеграции скрыты за флагом `FEATURE_INTEGRATIONS=false` по умолчанию (решение «по умолчанию» из MYD-FUNC-002).
4. `GOOGLE_CLIENT_ID` не задан → `503 ServiceUnavailable` (по ТЗ «503 или 404»).

**Вопросы владельцу:**
1. Нужно ли выполнить очистку `OAuthAccount` записей, созданных старым кодом (`providerUserId` = сырой credential / случайное значение)? Они перестанут совпадать с настоящим `sub`. (Не выполнялось без разрешения.)
2. Допустима ли форма `400` вместо `503/404` для unset `GOOGLE_CLIENT_ID` в ином случае? (Уже приведено к 503.)
3. Формула `completionRate` в аналитике сейчас `completed / total`; ТЗ предлагает `completed / (completed + unfinished with deadline in period)`. Оставить текущую или корректировать?

## 5. Финальный прогон (раздел 5)

| Команда | Результат |
|---|---|
| `pnpm --filter @my-day/api run test` | 15 файлов, **91 passed** (добавлено 15 инверсионных репро-тестов R1–R7) |
| `pnpm --filter @my-day/web run test` | 3 файла, **29 passed** |
| `pnpm` (workers/reminders) test | 1 файл, **7 passed** |
| `npx tsc -p tsconfig.json --noEmit` (api) | **проходит** |
| `npx tsc -p tsconfig.json --noEmit` (web) | **проходит** |
| `npx tsc -p tsconfig.json --noEmit` (packages/types, api-client, ui, workers/reminders) | **проходит** |
| `npx eslint "src/**/*.ts"` (api) | **проходит** |
| `npx eslint "src/**/*.{ts,tsx}"` (web) | **проходит** |
| `npx nest build` (api) | **проходит** |
| `npx next build` (web) | **проходит** (19 страниц) |
| `pnpm audit --prod --audit-level=high` (корень, api) | **0 уязвимостей (high)** |
| `docker compose build / up` | **не выполнено** (Docker недоступен — NEW-001) |
| Интеграционные тесты на реальной БД / Playwright e2e | **не выполнены** (нет PostgreSQL локально — NEW-001) |

## 6. Definition of Done и остаточные риски

| Требование (DoD) | Статус | Комментарий |
|---|---|---|
| P0 устранён (SEC-001 тесты отказа + e2e) | **готово** | Юнит-тесты отказа проходят; e2e не запущено (нет БД) |
| P1 устранены (SEC-002, SEC-003, FUNC-001, OPS-001) | **готово / не проверено** | Код готов; docker и реальная БД не доступны локально |
| Пользователь не может читать/изменять чужие данные | **готово** | FK-ворнеры OwnershipService + тесты 404/400 |
| Все изменяющие маршруты защищены CSRF | **готово** | CsrfGuard на ai, users, auth, reminders, notes, calendar, integrations |
| Вход, задачи, дашборд, напоминания работают UI→БД | **не проверено** | Требует реальной БД и запущенного стека |
| Даты корректны в TZ пользователя (вcl. DST) | **готово** | unit-тесты `zonedDayRange` |
| Нет фиктивных статусов/метрик | **готово** | Интеграции/ИИ помечены шаблонными/отключёнными |
| Экспорт и удаление аккаунта | **готово** | юнит-тесты `users.service.spec.ts` |
| Сборка воспроизводима (`pnpm install && pnpm build`) | **готово** (api + web) | Docker-сборка не проверена локально |
| Production-конфигурация безопасна | **готово** | fail-fast env, Secure куки, заголовки, trust proxy |
| `pnpm audit --prod --audit-level=high` = 0 | **готово** | в CI добавлен шаг |
| Документация соответствует коду | **готово** | ревизия `README.md`, `docs/*`, `.env.example` |

**Остаточные риски:**
- Docker-развёртывание и сквозные e2e не проверены из-за отсутствия Docker/PostgreSQL в текущей среде (NEW-001).
- Критерий FUNC-001 «создать напоминание → уведомление за ≤1 мин в интеграционном тесте» требует реальной БД.
- Prisma 5.22 → миграция на 6.x/7.x (DEP-001) отложена на отдельный PR с разрешением владельца, как и указано в аудите.

Изменения оставлены в рабочей деревьевой ветке `fix/audit-2026-11` (без коммита и push, по правилам аудита).
