# My Day — отчёт о доводке до production (адаптация MASTER PROMPT к фактическому репозиторию)

Дата: 2026-12-11/12. Ветка: `feat/habits` (изменения оставлены в рабочей копии, без коммита — как в предыдущем аудите `MYD_AUDIT_REMEDIATION_REPORT.md`).

## 0. Главное расхождение (проверка фактов, §3.1)

MASTER PROMPT описывает **другой кодбейз** («My Day v2»: Fastify 5, Zod 4,
Prisma 7 + `@prisma/adapter-pg`, `packages/contracts`, `apps/api/src/app.ts`,
`apps/api/src/modules/auth/google.ts`, `scripts/prune-runtime.mjs`,
`MY_DAY_V2_AUDIT_REPORT.md`). В предоставленном репозитории этого нет и
файла `my-day-v2.zip` рядом нет. Фактический стек:

- API: **NestJS 11** (`apps/api/src/main.ts`, Joi-валидация env, class-validator DTO);
- Web: **Next.js 15** (не Vite/React Router), прокси `/api` через rewrites;
- ORM: **Prisma 5.22** в корне (`prisma/schema.prisma`, `packages/types` вместо `packages/contracts`);
- Воркеры: отдельные пакеты `workers/*` на polling PostgreSQL (не BullMQ);
- pnpm 9.15.9, Node ≥22.12.

По правилу §3.1 («не чини вслепую») стек не переписывался. Бэклог адаптирован
к фактическому коду, решения по умолчанию из §8 применены и помечены ниже.
Те задачи, которые осмысленны только для отсутствующего v2-кода, честно
помечены «не применимо / требует решения владельца», а не имитированы.

## 1. Baseline F1–F8: ожидалось по промпту vs фактически

| # | Проверка из промпта | Ожидалось | Факт в этом репозитории | Итог |
|---|---|---|---|---|
| F1 | `pnpm install && lint && typecheck` | без ошибок | lint/typecheck зелёные (install не переустанавливал: node_modules на месте; в финале — принудительный прогон) | ✅ (аналог) |
| F2 | `pnpm test` | contracts 23, api 5, web 8 | api **99**, web **32**, workers/reminders **7** (всего 138) | ⚠️ числа другие, всё зелёное |
| F3 | пустая БД → `pnpm test:int` | 42 int-теста | интеграционного сьюта как класса нет (юнит-тесты на моках Prisma). Аналог: создана пустая БД `myday_v2_baseline`, `prisma migrate deploy` применил все 11 миграций | ⚠️ аналог выполнен |
| F4 | `migrate diff --from-migrations … --exit-code` | exit 0 | форма команды из промпта неприменима (Prisma 5, миграции в корне); эквивалент из CI репозитория `--from-url … --to-schema-datamodel --exit-code` → `No difference detected`, exit 0 | ✅ (аналог) |
| F5 | `pnpm audit --prod` | 0 | `No known vulnerabilities found`, также `--audit-level=high` — 0 | ✅ |
| F6 | `node apps/api/dist/main.js`, `/api/health/ready`, SPA с CSP | 200 | такого эндпоинта/раздачи SPA нет: API отдаёт `/api/health` (Nest, префикс `api`), SPA раздаёт Next. Поднятое API на scratch-БД: `GET /api/health` → 200 `{"status":"ok","db":"ok"}`; в Docker-смоуке — то же через web-прокси, CSP в заголовках web | ⚠️ аналог выполнен |
| F7 | `db.ts` содержит `TimeZone=UTC` | да | файла нет; `PrismaService` без опций сессии. Границы дня считаются в коде через `zonedDayRange(user.timezone)` (DST-тесты есть). **Отклонение от инварианта промпта** — см. риски | ❌ не соответствует (✅ исправлено 2026-12-12, см. §7) |
| F8 | `modules/auth/google.ts`: только credential, `jwtVerify`+audience, `email_verified` | да | Аналог в `apps/api/src/auth/auth.service.ts`: DTO только `credential`, `verifyIdToken({audience})`, проверка `email_verified === true`, 503 без `GOOGLE_CLIENT_ID`. **Но** есть автопривязка к существующему аккаунту с подтверждённым email (решение B5 прошлого аудита) — инвариант промпта «нет автопривязки» нарушен, см. риски | ⚠️ частично (✅ автопривязка убрана 2026-12-12, см. §7) |

## 2. Выполненные задачи (Этап A и части C/D по фактическому стеку)

### V2-01 (P1). Docker-образы и compose — сделано и проверено локально

Факты до: образы были ~610–636 МБ, `COPY` всего воркспейса в рантайм, пароль
Postgres захардкожен в compose (`myday:myday`), `env_file: .env` пробрасывался
и в web-контейнер (все секреты API в её окружении), healthcheck API мёртв
(`localhost` → IPv6 `::1`, а приложение слушает только IPv4 `0.0.0.0`).

Что сделано:

- `docker/api.Dockerfile`, `docker/web.Dockerfile`, `docker/workers.Dockerfile`:
  стадии `builder` → `deploy` → `runner`, отдельная цель `migrator`;
  рантаймы собираются **`pnpm deploy --prod --ignore-scripts`** + явное копирование
  `dist/` (api/workers) и `.next` без кэша (web), сгенерированный Prisma-клиент
  копируется отдельно. Важная находка: `pnpm prune` после удаления пакетов
  воркспейса **ломает линковку** (API падал с `Cannot find module '@nestjs/core'`) —
  поэтому deploy, а не prune. Базовые образы запинены по digest (`node:22-alpine@sha256:2dcb…`).
- `docker-compose.yml`: `POSTGRES_PASSWORD` обязателен из окружения (без дефолта);
  web — без `env_file`; всем runtime-сервисам `read_only`, `cap_drop: ALL`,
  `no-new-privileges`, tmpfs `/tmp` (web — ещё `/app/.next/cache`);
  healthcheck API через `127.0.0.1`; опциональный профиль `https` с Caddy
  (`docker/Caddyfile`, образ запинен по digest); порты `${WEB_PORT:-3000}` / `${POSTGRES_PORT:-5432}`.
- `.env.example`: `POSTGRES_PASSWORD`, `POSTGRES_PORT`, `WEB_PORT`, `DOMAIN`, `METRICS_TOKEN`.
- CI: новый job `docker` в `.github/workflows/ci.yml` — сборка всех образов,
  подъём стека, проверка health через web-прокси, CSP без Google при пустом
  client ID, метрики 401 без токена, размеры образов, логи при падении, `down -v`.
- Размеры (`docker images`, 2026-12-11): **api 432 МБ, web 1.04 ГБ, workers 369 МБ,
  migrator 790 МБ** (зафиксированы в README). Web не уменьшился относительно
  старого бейзлайна — Next + `.next` деревья; это честный текущий размер, не улучшение.

Проверка (полный смоук на изолированном проекте `mydayv2smoke`, порты 3100/15432):

- `docker compose up -d --build`: миграции применились к **свежей** БД (все 12, включая новую), migrate — до старта api;
- api healthy; `GET http://localhost:3100/login` → 200, CSP без доменов Google
  (`frame-src 'none'`), HSTS есть;
- `GET /api/health` через прокси → `status/db ok`;
- сквозное напоминание: регистрация → `POST /api/reminders` (remindAt +5 c) →
  воркер доставил за ≤30 c: `status=SENT`, создано in-app уведомление;
- `docker/Caddyfile`: `caddy validate` — `Valid configuration` (живой сертификат
  с реальным доменом не проверялся — нет домена).

### V2-03 (P2). Распределённые лимитеры — сделано (PostgreSQL, решение §8 по умолчанию)

- `apps/api/src/common/throttler/database-throttler-storage.ts`: реализация
  `ThrottlerStorage` на таблице **`rate_limits`** (`prisma/schema.prisma` +
  миграция `20261211070357_add_rate_limits`): один атомарный
  `INSERT … ON CONFLICT DO UPDATE … RETURNING count`, фиксированное окно,
  блокировка при `count > limit`, заблокированные хиты не инкрементят,
  ключ хранится только как SHA-256 (`throttlerName:key` — без IP/email в открытом виде),
  уборка истёкших строк таймером раз в 60 c. Интерфейс лимитера и `AppThrottlerGuard` не изменены;
  в `AppModule` — `ThrottlerModule.forRootAsync` с этим хранилищем. Зависимость `rxjs@7.8.1` добавлена явно в `@my-day/api` (нужна для перехватчика метрик; раньше была транзитивной).
- Тесты: юнит (5) + **интеграционный тест приёмки** (`database-throttler-storage.int.spec.ts`,
  запускается при `TEST_DATABASE_URL`): два инстанса хранилища с общей БД делят
  бакет `ip:email` для логина — 4-й хит на втором инстансе заблокирован; сброс после окна; cleanup.

### V2-10 (P3). CSP по конфигурации — сделано

- `apps/web/src/lib/csp-policy.mjs` (+ `.d.mts`): `buildContentSecurityPolicy({isDev, googleClientId})`;
  домены `accounts.google.com` / `*.googleusercontent.com` — только при заданном
  `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, иначе `frame-src 'none'` и ноль Google-источников.
  `next.config.mjs` использует её. Юнит-тест (4) на оба варианта + dev-only `unsafe-eval`.
- Отклонение (документировано в коде): `script-src 'unsafe-inline'` в проде сохранён —
  Next.js без nonce-CSP требует inline-скрипты загрузки; удаление ломает гидратацию.
  Это не соответствует инварианту промпта и требует отдельного решения (nonce middleware).

### V2-13 (P2). Наблюдаемость — сделано минимально, по-честному

- `apps/api/src/common/metrics/{metrics.service,metrics.interceptor}.ts` (глобальный перехватчик):
  `http_requests_total{method,route,status}`, `http_request_duration_seconds_{sum,count}` —
  лейбл только route-**pattern** (`/api/tasks/:id`), сырые URL в лейблы не попадают.
- `GET /api/health/metrics` в `HealthController`: Prometheus-текст, закрыт токеном
  (`METRICS_TOKEN`, `Bearer` или `X-Metrics-Token`, timing-safe сравнение);
  без токена в конфигурации — 503, с чужим — 401. БД-гейджи при скрейпе:
  `reminders_due_lag_seconds` (возраст самого старого due-напоминания),
  `reminders_failed_total` (текущие строки FAILED). `emails_failed_total` —
  счётчик неудачных отправок в `MailService` этого процесса (воркерное собственное
  копия mailer'а не учитывается — указано в HELP-тексте). OpenTelemetry не добавлялся
  (промпт допускает «или Prometheus»).
- Алерты описаны в `docs/deployment/DEPLOYMENT_GUIDE.md` (§ Metrics and alerts).
- Тесты: рендер/эскейп лейблов (3), авторизация эндпоинта 503/401/200 (3).
  В смоуке проверено вживую: без токена 401, с токеном — метрики с реальными счётчиками.

### V2-14 (P2). Автообновление зависимостей — сделано (конфиг; сам Renovate подключает владелец)

- `renovate.json`: `pinDigests: true` (actions/docker), группировка minor+patch,
  automerge только patch при зелёном CI, weekly lock-file maintenance.
- Все базовые Docker-образы и Caddy/Postgres в compose запинены по digest;
  GitHub Actions в CI уже были запинены по SHA (проверено).

## 3. Статусы остального бэклога

| ID | Статус | Комментарий |
|---|---|---|
| V2-02 | ❌ не применимо | Нет пары схем v1→v2 этого промпта; скрипт миграции писать не из чего |
| V2-04 | ✅ сделано (2026-12-12, batch 4) | Playwright на prod-сборке: 3 сценария на стабах + ungated axe на login/forgot/reset/verify + gated реальный флоу (`E2E_REAL_API=1`): регистрация → нейтральный notice → вход → создание события → неделя → axe чист. Локально без флага — 7 passed / 1 skipped, с флагом — 8/8. См. §9 |
| V2-05 | ✅ сделано (2026-12-12) | TOTP 2FA: RFC 6238 без новых зависимостей, секрет AES-256-GCM под `TWO_FACTOR_ENCRYPTION_KEY`, challenge-шаг после пароля и Google, replay-protection по счётчику, 8 резервных кодов (SHA-256), UI в login и Settings. Voluntary (§8), 503 на setup без ключа |
| V2-06 | ✅ сделано (2026-12-12) | Web Push: подписки в API (`/push/*`, owner-scope, конфликт чужого endpoint → 409, без VAPID → 503), service worker `sw.js`, кнопка в Settings, отправка из воркера напоминаний (`web-push`) с прунингом мёртвых endpoint (404/410). Без `VAPID_*` — честно отключён, не фейк |
| V2-07 | ❌ по умолчанию (§8 = Нет) | Интеграции выключены флагом и скрыты; AI — шаблонный помощник, помечен как таковой |
| V2-08 | ✅ сделано (2026-12-12, batch 4) | RRULE-expansion в wall-clock таймзоны события (DST-корректно, FREQ/INTERVAL/COUNT/UNTIL), `CalendarEventOverride` (пропуск/перенос одного вхождения, owner-scope, 404 чужому / 400 не-вхождению), UI: месяц/неделя/agenda, HTML5 drag&drop с сохранением wall-clock времени. См. §9 |
| V2-09 | ✅ сделано (2026-12-12) | «Sudo»: `POST /auth/sudo` (пароль / TOTP / backup-код / свежий Google credential с совпадающим `sub`), `Session.sudoVerifiedAt`, свежесть 10 мин, `SudoGuard` на delete-account, disable-2FA и setup-2FA; смена пароля тоже помечает сессию sudo-fresh |
| V2-11 | ❌ не сделано | UX-доработки из списка не реализованы в этой сессии |
| V2-12 | — | В промпте отсутствует как задача |
| V2-15 | ⚠️ скрипт готов, прод-нагрузки нет | `scripts/load-test.mjs` (pnpm load-test), прогнан локально: 60 req, 0 ошибок, p50≈53мс p95≈196мс. pg_trgm-индексы — ручной идемпотентный скрипт `prisma/manual/search-trgm-indexes.sql` (не миграция: Prisma 5.22 не моделирует `gin_trgm_ops`, иначе `migrate diff` навсегда грязный — проверено) |
| V2-16 | ✅ сделано (2026-12-12) | Email-outbox: `outbound_emails` + диспетчер в API-процессе. Токен и письмо — одной транзакцией; атомарный claim между инстансами, backoff ×2 до 5 попыток → FAILED, stale-PROCESSING reclaim, метрики pending/failed. Напоминания воркера не маршрутизируются (у Reminder своя durable очередь) |
| V2-17 | ⚠️ частично | Паритет ключей ru/en/uz покрыт юнитом (`i18n.test.tsx` «ships the same keys for every locale») и подтверждён скриптом: 242 ключа × 3 локали, пропусков 0. Остаток: auth-страницы forgot/reset/verify местами хардкодят EN-строки (напр. заголовки); качество переводов не ревьюилось |
| V2-18 | ⚠️ частично (2026-12-12, batch 4) | Календарь: настоящие `<label htmlFor>`, `role="alert"`, список `<ul>/<li>` с `<time dateTime>`, delete-кнопки с именем, `aria-live`. Batch 4: axe (critical/serious = 0) на логине, календаре, forgot/reset/verify; фиксы контраста (`--muted` поднят, убраны `muted/60` и белый-на-accent); axe-helper ждёт конца fade-in анимаций (иначе axe снимает полупрозрачное состояние — ложные color-contrast). Остаток: axe по остальным authenticated-страницам не гонялся |
| V2-19 | ⊘ не применимо | Предупреждение касается Prisma 7 adapter-pg, которого здесь нет (Prisma 5.22) |

## 4. Существующие отклонения от инвариантов §5

> Обновлено 2026-12-12 (вторая сессия): пункты 1, 3, 4, 6 (Origin), 7 закрыты;
> пункты 2 и 5 — частично; пункт 8 закрыт реализацией V2-05. Детали — §7.
> Третья сессия: пункт 5 закрыт для скриптов (nonce), пункт 6 — лимит тела
> 512 КБ. Остатки: регистрация-409 (п.2), `style-src 'unsafe-inline'` (п.5).
> Детали — §8.
> Batch 4: пункт 2 закрыт (неразличимая регистрация). Единственный остаток §4 —
> `style-src 'unsafe-inline'` (п.5). Детали — §9.

1. **Google-автопривязка** (`auth.service.ts`): при `email_verified` аккаунт
   привязывается к существующему пользователю с тем же email. Промпт требует
   запрета; прошлый аудит (B5) выбрал привязку только при подтверждённом email.
   Изменение ломает UX существующей привязки — нужно явное решение владельца.
2. **Регистрация различает существующие email** (409 Conflict), а «забыли пароль»
   не выполняет фиктивный Argon2 для несуществующих email — тайминговый перебор возможен.
   ✅ Закрыто в batch 4 (§9): регистрация всегда отвечает одинаковым нейтральным
   201 (свежий email — аккаунт + письмо верификации; занятый — dummy Argon2,
   ничего не отправляется), сессия при регистрации не выдаётся.
3. **Токены в ссылках писем** — `?token=` в query (попадают в логи прокси/Referer),
   а не `#token=` во фрагменте, как требует промпт.
4. **Cookie** без префикса `__Host-` (хотя `HttpOnly`, `SameSite=Strict`, `Secure` вне dev):
   имя `my_day_session`, `path=/`.
5. **CSP** `script-src 'unsafe-inline'` в проде (см. V2-10). ✅ Закрыто в §8 для
   скриптов: per-request nonce в middleware, `script-src 'self' 'nonce-…'`.
   Остаток: `style-src 'unsafe-inline'` (нужен компонентам UI).
6. **Origin-проверки для POST/PATCH/DELETE нет** отдельной — защита CSRF double-submit
   (HMAC от сессии, `CsrfGuard` на изменяющих маршрутах). Origin закрыт в §7.
   Лимит тела — дефолт Express (~100 КБ), не 512 КБ. ✅ Закрыто в §8: 512 КБ,
   превышение → 413 `PAYLOAD_TOO_LARGE` (проверено вживую).
7. **Сессия БД не переводится в UTC** (F7): корректность границ дня держится на
   прикладном `zonedDayRange`, что тестами подтверждено, но это не инвариант промпта.
8. Вход в Google и обычный вход не имеют второго шага (нет 2FA, V2-05).

## 5. Финальная верификация (после всех изменений)

| Проверка | Результат |
|---|---|
| `turbo run lint typecheck --force` | 16/16 задач зелёные |
| `turbo run test --force` | api **110 passed** (+2 int skipped без env), web **36**, reminders **7** — все зелёные (было 99/32/7; прирост — новые тесты V2-03 5, V2-10 4, V2-13 6, итого +11 api / +4 web; в api было 99, стало 110) |
| Интеграционный тест V2-03 с `TEST_DATABASE_URL` (scratch-БД) | 7/7 (5 unit + 2 int) |
| `turbo run build --force --filter=@my-day/api... --filter=@my-day/web...` | успешно |
| `prisma migrate diff --from-url --to-schema-datamodel --exit-code` | `No difference detected` |
| `pnpm audit --prod --audit-level=high` | 0 уязвимостей |
| `docker compose config -q` (+ с профилем `https`) | exit 0 |
| Docker smoke (локально) | см. V2-01: свежая БД, миграции, health, CSP, метрики, доставка напоминания — всё работает в hardened-контейнерах |

## 6. Риски и следующие шаги

- **Главный риск — неопределённость источника**: если владелец имел в виду именно
  Fastify-репо `my-day-v2.zip`, его нужно предоставить; сделанная здесь работа
  переносима концептуально (V2-03/10/13/01), но код — для Nest-стека.
- Web-образ 1.04 ГБ велик; следующие оптимизации (standalone output Next или deploy с ручным отрезанием `.next/server` трейсинга) требуют отдельного изменения с регрессионным смоуком.
- CI job `docker` в этой среде не запускался (нет GitHub Actions) — проверен только его эквивалент локально; возможны шероховатости (например, grep по login-странице).
- Изменения лежат в рабочей копии ветки `feat/habits` без коммитов (правило прошлого аудита). Перед коммитом: выписать `POSTGRES_PASSWORD`/`METRICS_TOKEN` в `.env` окружения по `.env.example` (локальный `.env` уже дополнен, он в .gitignore).
- Следующий по приоритету этап после решения по §4: V2-16 (outbox) + V2-05 (2FA) или V2-04 (полное e2e) — по выбору владельца.

Изменённые/созданные файлы: см. `git status` (17 изменённых, среди новых —
`docker/Caddyfile`, `renovate.json`, `CHANGELOG.md`, миграции `add_rate_limits`,
модули `common/throttler`, `common/metrics`, `csp-policy.*`, тесты к ним).
Секретов в коде/логах нет; `.env` не коммитится.

## 7. Продолжение (2026-12-12): V2-16, V2-05, закрытие §4

Вторая сессия по запросу владельца («continue left part»). Реализованы
следующие по приоритету пункты; новые знания — миграция
`20261212120000_add_outbox_and_totp` (генерирована `prisma migrate diff`
между старой и новой схемами, применена на локальную БД и на свежую scratch-БД).

### Что сделано

- **V2-16 outbox** (`apps/api/src/mail/outbound-mail.dispatcher.ts`):
  forgot-password и верификация вставляют токен + письмо одной
  транзакцией; диспетчер опрашивает `outbound_emails` каждые 15 с
  (`OUTBOUND_MAIL_INTERVAL_MS`), claim — условный `updateMany`, повторы с
  экспоненциальным backoff до 5 попыток → `FAILED`, зависшие `PROCESSING`
  старше 5 мин возвращаются в очередь. Тело письма в `lastError` не пишется.
  Без SMTP — dev-sink (пометка SENT, как раньше). Метрики
  `outbound_emails_pending` / `outbound_emails_failed` (+алерты в deployment guide).
- **V2-05 TOTP 2FA** (`apps/api/src/auth/totp.ts` — RFC 4226/6238 на голом
  `node:crypto`, без новых зависимостей; секрет AES-256-GCM под ключом из
  `TWO_FACTOR_ENCRYPTION_KEY`): setup → confirm (+8 резервных кодов, только
  хэши в БД) → login: после верного пароля или Google-credential сессия НЕ
  выдаётся, возвращается challenge (10 мин, 5 попыток); replay кода
  блокируется `totpLastCounter`. Отключение — код + пароль (step-up для
  пароль-аккаунтов, частично закрывает V2-09). UI: второй шаг на странице
  входа (i18n ru/en/uz) и секция в Settings.
- **§4 закрыто**: (1) Google больше не автопривязывается к пароль-аккаунту —
  409 «sign in with your password» (тесты обновлены); (2) forgot-password
  для неизвестного email выполняет dummy Argon2 (регистрация по-прежнему
  отвечает 409 на существующий email — осознанный остаток); (3) токены
  писем — во фрагменте `#token=` (страницы читают из hash и чистят адрес;
  `?token=` принимается как переходный фолбэк); (4) куки с префиксом
  `__Host-` при Secure (обе формы читаются); (6) `CsrfGuard` проверяет
  `Origin` против Host/APP_URL, когда заголовок есть (лимит тела остался
  дефолтом Express — не § инвариант 512 КБ); (7) сессия БД принудительно в
  UTC через `options=-c timezone=UTC` в `PrismaService` и в DATABASE_URL
  compose (проверено на сервере с не-UTC дефолтом: без параметра — Tashkent,
  с параметром — UTC).
- **V2-04 расширен**: новый Playwright-сценарий login-TOTP (стабы API).

### Проверка второй сессии

| Проверка | Результат |
|---|---|
| `turbo run lint typecheck --force` | 16/16 |
| `turbo run test --force` | api **131 passed** (+2 int skipped), web **36**, reminders **7** (прирост +21 api: totp 7, dispatcher 4, csrf/origin 5, auth 2FA+outbox 5) |
| Playwright e2e | **3/3 passed** (smoke ×2 + login-totp) |
| Интеграция на scratch-БД `myday_v2_cont` | миграции с нуля применены; `migrate diff --exit-code` — No difference; живой HTTP-флоу: register → setup → confirm (8 backup codes) → foreign Origin = 403 → forgot → outbox `SENT:2`, fragment-links 2 / query-links 0 → login = requiresTotp без cookie → `/auth/login/totp` → сессия → `/auth/me` 200 |
| Throttler int-тест на scratch-БД | 7/7 |
| `pnpm audit --prod --audit-level=high` | 0 |
| `docker compose build api` | успешно, 432 МБ |

### Что осталось (честно)

- **V2-06 Web Push** — не сделан (нужны VAPID, service worker, подписки,
  отправка из воркера); в UI не рекламируется.
- **V2-08 календарь** (оверрайды вхождений, неделя-сетка, drag&drop),
  **V2-11 UX**, **V2-15** (нагрузочное тестирование, скрипта нет),
  **V2-18** (аудит доступности календаря) — не сделаны.
- §4 остаток: регистрация различает существующие email (409); CSP
  `script-src 'unsafe-inline'`; лимит тела Express по умолчанию; воркеры в
  локальной разработке берут TZ из `DATABASE_URL` (в compose параметр есть).
- **V2-09** — частично: password step-up на delete/change-password/disable-2FA;
  отдельного «sudo»-флага сессии и свежего Google credential для
  Google-only аккаунтов нет.
- V2-02/V2-19 неприменимы (нет v2-кодбейза), V2-07 — по умолчанию «нет».

## 8. Продолжение (2026-12-12, третья сессия): V2-09, V2-06, CSP-nonce, V2-15/V2-18

Третья сессия по запросу владельца («continue left part»). Миграция
`20261212130000_add_sudo_and_push` (сгенерирована `prisma migrate diff` из
предыдущей схемы): `Session.sudoVerifiedAt`, модель `PushSubscription`,
индекс `Reminder[status, remindAt]` под due-запрос воркера. Применена на
локальную БД и на свежую scratch-БД `myday_v2_cont2`.

### Что сделано

- **V2-09 sudo**: `POST /auth/sudo` (password → TOTP/backup-код → свежий
  Google credential с `sub`, равным привязанному аккаунту) ставит
  `sudoVerifiedAt` текущей сессии; свежесть — 10 мин
  (`apps/api/src/common/sudo.ts`). `SudoGuard` стоит на `DELETE /users/me`,
  `POST /auth/2fa/disable`, `POST /auth/2fa/setup`: пропускает свежую sudo
  ИЛИ эквивалентный step-up в теле (сервисы его всё равно проверяют —
  тело не слабее sudo). Setup-2FA без тела фактически требует sudo.
  Смена пароля помечает текущую сессию sudo-fresh. UI: Settings сначала
  делает sudo по введённому паролю.
- **V2-06 Web Push**: зависимость `web-push` в воркере напоминаний.
  API: `GET /push/vapid-public-key` (503 без `VAPID_PUBLIC_KEY`),
  `POST/GET/DELETE /push/subscriptions` только под сессию; endpoint,
  принадлежащий другому аккаунту, → 409 (не переприсваивается).
  `apps/web/public/sw.js` (push → showNotification, клик → focus/navigate),
  `src/lib/push.ts`, секция «Browser notifications» в Settings.
  Воркер после транзакции уведомления шлёт push по подпискам пользователя
  и удаляет endpoint с 404/410; без VAPID — no-op. Ключи/endpoint в логи
  не пишутся (только id подписки). `VAPID_*` — в `.env.example` и Joi-схеме.
- **CSP nonce** (закрывает §4 п.5 для скриптов): `apps/web/src/middleware.ts`
  ставит per-request nonce (`script-src 'self' 'nonce-…'`, без
  `unsafe-inline`/`unsafe-eval` для скриптов), статичный CSP из
  `next.config.mjs` убран (дублирующиеся CSP пересекаются и ослабляют
  политику). Fallback без nonce сохраняет старое поведение только в тестах
  юнит-политики. Проверено на production-сборке: заголовок с nonce +
  Playwright 3/3 (гидратация работает).
- **Лимит тела 512 КБ**: `useBodyParser` json/urlencoded в общем
  `configureApp`. Нашлась и исправлена деталь: body-parser бросает обычный
  `PayloadTooLargeError`, и `HttpExceptionFilter` превращал его в 500 —
  теперь 4xx-ошибки парсера мапятся в свой статус (413
  `PAYLOAD_TOO_LARGE`, 400 для битого JSON), 5xx по-прежнему generic.
  Живьём: ~200 КБ → 400 (валидация), ~600 КБ → 413.
- **V2-18 календарь**: `<label htmlFor>` (title/start/end), `role="alert"`,
  события списком `<ul>/<li>` с `<article>` и `<time dateTime>`, кнопка
  удаления `aria-label="Delete event <title>"`, `aria-live="polite"` для
  загрузки, sr-only счётчик событий.
- **V2-15**: `scripts/load-test.mjs` (`pnpm load-test`, без зависимостей):
  `--requests/--concurrency/--base-url` или env, `SESSION_COOKIE`
  включает `/api/search` и `/api/tasks`, печатает p50/p95/p99, exit 1 при
  >1% ошибок. pg_trgm: гипотеза «миграция» проверена и **отвергнута** —
  `migrate diff` на свежей БД хотел дропнуть все 13 индексов (Prisma 5.22
  не моделирует `gin_trgm_ops`). Итог: идемпотентный ручной скрипт
  `prisma/manual/search-trgm-indexes.sql` + раздел в deployment guide;
  `migrate diff --exit-code` снова чистый.

### Проверка третьей сессии

| Проверка | Результат |
|---|---|
| `turbo run lint typecheck test --force` | 22/22: api **147 passed** (+2 int skipped без env), web **37**, reminders **10** |
| Миграции на свежей scratch-БД `myday_v2_cont2` | `migrate deploy` ок; `migrate diff --from-url --to-schema-datamodel --exit-code` → `No difference detected`, exit 0 |
| Живой HTTP-флоу (API на scratch-БД, сгенерённые VAPID) | register → setup-2FA без sudo = **403** → sudo неверный пароль = 401 → sudo верный = 201 → setup = 201 → confirm включён (8 backup-кодов) → VAPID-ключ 200 → push-подписка = 201 → тело ~200 КБ = 400, ~600 КБ = **413 PAYLOAD_TOO_LARGE**; отдельный свежий юзер: `DELETE /users/me` без sudo = **403**, с неверным паролем = 401, аккаунт жив |
| Load-smoke | 60 запросов / concurrency 10 против scratch-API с cookie: 0 ошибок, p50≈53 мс, p95≈196 мс, ~114 req/s |
| Playwright на production `next start` | **3/3 passed** под nonce-CSP (заголовок проверен curl-ом) |
| Throttler int-тест с `TEST_DATABASE_URL` (scratch) | passed |
| `pnpm audit --prod` | `No known vulnerabilities found` |
| `docker compose build api worker-reminders` | успешно: api 432 МБ, worker-reminders 370 МБ |

### Что осталось (честно, после третьей сессии)

- **V2-08** календарные фичи (оверрайды вхождений, неделя-сетка,
  drag&drop) — не сделано.
- **V2-11** UX-пакет — не сделано.
- **V2-04** полное e2e с реальным API + axe — нет; есть 3 Playwright-
  сценария на стабах/prod-рендере.
- **V2-17/V2-18 остатки**: a11y правлась только страница календаря;
  полный аудит не проводился.
- **§4 остатки**: регистрация по-прежнему различает существующие email
  (409); CSP `style-src 'unsafe-inline'`; Google-only аккаунт без 2FA не
  может пройти sudo из Settings-UI (в API sudo по Google credential есть,
  в UI для него отдельного шага нет).
- **V2-15 остаток**: локальный load-smoke — не нагрузочный тест прода;
  trigram-индексы применяются вручную DBA-скриптом (см. deployment guide).
- **V2-06 остаток**: живой браузерный push end-to-end (реальный
  PushManager + push-сервис) в этой среде не гонялся — только API,
  воркер-юниты и генерация подписки через API. Нужны настоящие `VAPID_*`
  в окружении и клик в браузере.
- V2-02/V2-19 неприменимы, V2-07 — по умолчанию «нет» (§8).
- CI job `docker` на GitHub Actions по-прежнему не запускался (нет
  доступа); локальный эквивалент и `docker compose build` — зелёные.
- Всё по-прежнему в рабочей копии ветки `feat/habits`, без коммита.

## 9. Финальный batch (2026-12-12, четвёртая сессия): V2-08, неразличимая регистрация, Google-sudo UI, axe + real-API e2e

Миграция `20261212140000_add_calendar_overrides` (сгенерирована `prisma migrate diff`
из предыдущей схемы): модель `CalendarEventOverride`
(unique `[seriesId, occurrenceStartAt]`, каскады). Применена на локальную БД
и на свежую scratch-БД `myday_v2_cont3`.

### Что сделано

- **V2-08 календарь**: `apps/api/src/calendar/recurrence.ts` — expansion в
  wall-clock таймзоны события (09:00 остаётся 09:00 local через DST);
  поддерживаются FREQ/INTERVAL/COUNT/UNTIL, BYxxx игнорируются по дизайну,
  потолок 1000 вхождений, monthly clamp (31 янв → 28 фев).
  `CalendarService.list` расширяет серии и применяет оверрайды (отменённые
  пропущены, перенесённые релокейтятся; строки несут
  `occurrenceStartAt`/`isOverride`). `POST|DELETE
  /calendar/events/:id/occurrences/:occurrenceStartAt/override` —
  owner-scope: не-серия → 400, не-вхождение → 400, чужая серия → 404.
  UI (`(app)/calendar/page.tsx` переписан): месяц/неделя/agenda, навигация
  prev/next/today в пользовательской TZ (пн — первый день недели),
  create-форма с реккурентностью, пропуск/восстановление вхождения,
  удаление серии с confirm, неделя-сетка с HTML5 drag&drop (recurring →
  override, single → update; wall-clock время сохраняется).
- **Неразличимая регистрация** (закрывает §4 п.2): свежий и занятый email
  получают одинаковый 201
  `{success:true,data:{message:'If this email can be registered, a verification link is on its way.'}}`;
  сессия не выдаётся ни в одной ветке. Свежий: аккаунт создаётся, письмо
  верификации — в outbox, вход — после активации по ссылке. Занятый: dummy
  Argon2, ничего не отправляется. `AuthRegisterResult = {message: string}`;
  UI входа показывает нейтральный notice (`auth.registerCheckInbox`, ru/en/uz).
- **Google-sudo UI**: `apps/web/src/components/google-sudo.tsx` — GIS-кнопка →
  `POST /auth/sudo` с credential (бэкенд сверяет `sub` привязанного аккаунта);
  рендерится только при `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. Закрывает остаток §8
  («Google-only аккаунт не может пройти sudo из Settings-UI»). Ключи
  `settings.sudoGoogle*` в ru/en/uz.
- **V2-04/V2-18**: `@axe-core/playwright` в web devDeps.
  `apps/web/e2e/real-api.spec.ts`: ungated axe на логине (critical/serious
  обязаны быть пустыми) + gated `E2E_REAL_API=1` реальный флоу против живого
  API (register → notice → sign-in → событие → неделя → axe).
  Находки axe исправлены в проде: токен `--muted` поднят (110 128 158 →
  124 144 174) до ≥4.5:1 на тёмной теме, убраны `text-muted/60` (контраст
  2.42) и белый текст на accent (2.19 → `text-accent-fg`).
  Финальный добор аудита остатков: `a11y.spec.ts` — axe на
  forgot/reset/verify; в `.env.example` добавлены `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
  и `FEATURE_INTEGRATIONS` (нашлись сверкой env-переменных кода с примером).
  ⚠️ Грабли окружения: Next rewrite `/api` запекается при сборке из `API_URL` —
  прод-сборка с `API_URL=http://localhost:3001` требует API именно на 3001
  (иначе тихие 500 от прокси); в Docker/compose согласовано через env.

### Проверка четвёртой сессии

| Проверка | Результат |
|---|---|
| `turbo run lint typecheck test --force` | 22/22: api **167 passed** (+2 int skipped без env), web **37**, reminders **10** |
| Юниты batch 4 (целевой прогон) | recurrence + calendar overrides + register-no-enumeration: **44 passed** |
| Throttler int-тест с `TEST_DATABASE_URL` (scratch) | 2 passed |
| Миграции на свежей scratch-БД `myday_v2_cont3` | `migrate deploy` ок; `migrate diff --exit-code` → `No difference detected`, exit 0 |
| `pnpm build` (turbo) | 7/7 успешно |
| `pnpm audit --prod` | `No known vulnerabilities found` |
| Playwright на production `next start` | **8/8 с флагом** (без флага: 7 passed / 1 gated skipped): 3 на стабах + axe login/forgot/reset/verify + реальный флоу register→login→calendar→week→axe |
| Живой API-скрипт (scratch-БД, 10 проверок) | **10/10**: регистрация свежая = дубликат (идентичные тела, без сессии) → login → серия WEEKLY;COUNT=4 → список ×4 → пропуск 21.12 → список ×3 без него → чужой override = **404** → не-вхождение = **400** |
| `docker compose build api web` | успешно: api 432 МБ, web 1.06 ГБ |

### Финальный статус бэклога

| ID | Статус |
|---|---|
| V2-01 Docker/Compose/Caddy-профиль | ✅ |
| V2-02 | ❌ неприменимо (нет пары схем v1→v2) |
| V2-03 Postgres-throttler | ✅ |
| V2-04 e2e (axe + real API) | ✅ (batch 4) |
| V2-05 TOTP 2FA | ✅ |
| V2-06 Web Push | ✅ (без живого браузерного теста — см. ниже) |
| V2-07 интеграции/AI | ❌ по умолчанию §8 = «нет» |
| V2-08 календарь (overrides/неделя/drag&drop) | ✅ (batch 4) |
| V2-09 sudo | ✅ |
| V2-10 CSP (Google-домены) | ✅ |
| V2-11 UX-пакет | ❌ не сделан (специфика в репозитории отсутствует) |
| V2-13 метрики | ✅ |
| V2-14 Renovate/pinning | ✅ |
| V2-15 load-smoke + trigram-скрипт | ✅ скрипт; продакшн-нагрузки не было |
| V2-16 email-outbox | ✅ |
| V2-17 i18n | ⚠️ было (ru/en/uz), аудита полноты не было |
| V2-18 a11y | ⚠️ axe чист на логине, календаре и forgot/reset/verify; остальные страницы не аудитировались |
| V2-19 | ⊘ неприменимо (Prisma 5.22, не 7) |

### Что осталось (честно, финальный остаток)

- **V2-11** — UX-доработки; в репозитории/промпте конкретного списка нет.
- **V2-17/V2-18 остатки**: axe покрывает логин, календарь и публичные
  forgot/reset/verify; остальные страницы не аудитировались. Паритет ключей
  i18n доказан юнитом (242×3), но forgot/reset/verify местами хардкодят EN.
- **CSP `style-src 'unsafe-inline'`** — последний остаток §4: 14 инлайн-стилей
  с динамическими цветами/процентами не рефакторены.
- **V2-15**: только локальный smoke; продакшн-нагрузка не гонялась.
- **CI**: job `docker` на GitHub Actions ни разу не выполнялся на GitHub
  (нет доступа) — проверен локальный эквивалент.
- **Caddy HTTPS** с реальным доменом не тестировался (домена нет).
- **Web Push** end-to-end в живом браузере не гонялся (нужны настоящие
  `VAPID_*` + PushManager); API и воркер покрыты юнитами и живым API-флоу.
- V2-02/V2-19 неприменимы, V2-07 — по умолчанию «нет» (§8).
- Всё в рабочей копии ветки `feat/habits`, **без коммитов** (91 запись в
  `git status` на момент закрытия); секреты не печатались и не коммитятся,
  локальный `.env` в `.gitignore`.
