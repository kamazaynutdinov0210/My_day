# My Day Rust Port — Architecture Decision Records

Each ADR is short; numbered in order and never renumbered. Status: `accepted (2026-12-19)`,
or `superseded by ADR-NNN`. Answers came from the user's grilling rounds on 2026-12-19.

## ADR-001: Rust owns API + workers + desktop core; web stays TypeScript
Status: accepted (2026-12-19)

Context: NestJS API + Next.js web + 3 functional workers (plus a no-op sync stub) + Electron
main-process core. `rust-anything` targets servers/CLIs, not browser UIs. The user directed that
the result is a standalone exe needing no host.

Decision: The Rust app owns the HTTP API, workers, data layer and desktop main-process core.
`apps/web`, `packages/ui`, `packages/api-client` stay TypeScript and talk to the Rust API over the
same HTTP contract. `apps/web` is built as a static export bundled into the exe (ADR-014).

Consequences: `packages/types` is reference (Rust defines matching wire types). The TS original
stays in the repo as reference and for verification.

## ADR-002: Web framework is Axum
Status: accepted (2026-12-19)

Context: NestJS/Express with cookie auth, CSRF guard, throttling, JSON envelope `{ success, data }`.

Decision: Axum (tokio + tower/tower-http) bound to 127.0.0.1 on a random port inside the exe,
with hand-written equivalents of the Nest guards, filters, validation and envelope.

Consequences: Middleware for CSRF, session auth, Origin, TRUST_PROXY, throttling and security
headers; error envelope and messages match the original.

## ADR-003: Server data layer is SQLx against PostgreSQL
Status: superseded by ADR-012 (2026-12-19)

Context: Prisma with PostgreSQL (`prisma/schema.prisma`) and a SQLite desktop schema.
Originally accepted in Q3, then overridden: the exe has no server/host (Q11/Q12).

## ADR-004: Desktop database is SQLite via SQLx
Status: accepted (2026-12-19)

Context: Desktop data lives in `%LOCALAPPDATA%\MyDay\Data\database\myday.db` using
`prisma/desktop/schema.prisma`. Offline operation must not need a database server.

Decision: Use SQLx's SQLite driver against the existing desktop schema (unchanged). Existing
`myday.db` files open as-is, including `_prisma_migrations` bookkeeping.

Consequences: SQL helpers replicate Prisma SQLite behavior (dates stored as integers, JSON
encoding, boolean ints, case-insensitive LIKE behavior).

## ADR-005: Workers map to separate Rust binaries
Status: superseded by ADR-013 (2026-12-19)

Context: docker-compose ran workers as separate processes. Overridden: the exe embeds all
workers in-process (Q11/Q13).

## ADR-006: Session/auth parity
Status: accepted (2026-12-19)

Context: Auth uses Argon2id (`argon2` npm), SHA-256-hashed session tokens, stateless HMAC-SHA256
double-submit CSRF keyed from `CSRF_SECRET`, TOTP secrets AES-256-GCM under HKDF from
`TWO_FACTOR_ENCRYPTION_KEY`, replay protection via `totpLastCounter`, backup codes HMAC/HKDF with
legacy SHA-256 compatibility, atomic 2FA challenge/backup-code consumption, sudo step-up, and a
per-account throttler bucket.

Decision: Exact parity — Argon2id compatible with existing hashes, identical HMAC CSRF derivation,
identical TOTP/HKDF/AES-GCM formats and replay counter, same cookie names/flags and error wording,
same transactional atomicity.

Consequences: Existing accounts and 2FA secrets keep working after upgrade (ADR-016).

## ADR-007: Desktop shell is Tauri v2
Status: accepted (2026-12-19)

Context: Electron main process owns data-dir, DPAPI secrets (`safeStorage`), backups,
migrations, local proxy, child processes and IPC (`desktop:*`, `storage:*`, `ai:*`). The renderer
talks only to the loopback proxy origin.

Decision: Tauri v2 — the Rust core owns the former main-process logic, the web UI runs in the
webview, and IPC command names/payloads match the existing preload bridge.

Consequences: Existing user data must remain readable: SQLite myday.db, DPAPI-encrypted
`secure-config.json` (2FA encryption key loss would break logins), backups,
`database-metadata.json`.

## ADR-008: Equivalence bar — exact HTTP contract
Status: accepted (2026-12-19)

Context: Web and desktop test suites rely on the current HTTP contract.

Decision: Exact — same routes/methods/status codes/JSON fields and exact error message wording;
error bodies compared byte-for-byte. Web test suites must pass unchanged against the Rust backend.

Consequences: Recording compares error bodies exactly; mismatch is a port bug.

## ADR-009: Dependencies mapping
Status: accepted (2026-12-19); Postgres clause superseded by ADR-012

Context: NestJS, class-validator/transformer, joi, helmet, cookie-parser, argon2, nodemailer,
web-push, google-auth-library, @prisma/client, rxjs, multer, plus Tauri v2 shell.

Decision: `axum` + `tokio` + `tower-http`; `sqlx` (SQLite only); `argon2`; `hmac` + `sha2` +
`hkdf` + `aes-gcm`; Google ID-token verification crate; `lettre` for SMTP; `web-push`; `url` +
`idna`; `serde`/`serde_json`; `tauri` v2 for the shell.

Consequences: No new network runtime deps beyond what the app already uses (AI provider, SMTP,
push services, Google auth). Desktop stays offline-capable.

## ADR-010: Targets and cutover
Status: superseded by ADR-015 (2026-12-19)

Context: Originally Windows x64 + Linux x86_64 with incremental front-door cutover. Targets
narrowed to the single Windows x64 exe (Q15); cutover flow retained in ADR-018.

## ADR-011: Single self-contained exe runtime
Status: accepted (2026-12-19)

Context: The user requires an exe app needing no host, servers, or other runtime installs.

Decision: Ship ONE Windows x64 executable (Tauri v2) that embeds the Axum HTTP API on
127.0.0.1 (random port), SQLite storage, workers (tokio tasks), and the UI. No Node.js,
PostgreSQL, Docker, or separate server process at runtime.

Consequences: The TS/Node stack is reference only. The exe runs fully offline except for
explicit user-configured integrations.

## ADR-012: SQLite only via SQLx (supersedes ADR-003)
Status: accepted (2026-12-19)

Context: No host/server means no PostgreSQL in the exe. The desktop schema already persists
all data in SQLite.

Decision: Use SQLite exclusively via SQLx against `prisma/desktop/schema.prisma` and
`prisma/desktop/migrations/**`, unchanged. Drop PostgreSQL/server deployment from the Rust app.

Consequences: One SQL dialect to port and verify; existing `myday.db` files open unchanged.
Prisma's SQLite quirks must be matched (integer timestamps, booleans, JSON lists).

## ADR-013: Workers run in-process as tokio tasks (supersedes ADR-005)
Status: accepted (2026-12-19)

Context: Three functional workers plus a no-op sync stub. The exe must not spawn child processes.

Decision: Start reminders, analytics, and notifications loops as tokio tasks in the exe, stop
them cleanly on exit. No separate worker binaries. Drop the `workers/synchronization` stub.

Consequences: Same poll intervals (reminders 30s, analytics daily/60s semantics as coded,
notifications 60s), same DB queries/transactions, same error tolerance.

## ADR-014: Web UI bundled as a static export in the webview
Status: accepted (2026-12-19)

Context: Next.js UI currently needs a Node server. The exe has no host.

Decision: Build `apps/web` with `output: 'export'` using minimal TypeScript-only adjustments
(client-side locale instead of `cookies()` in the layout, security headers/CSP applied by the Rust
layer, API same-origin) and embed the static output in the exe/Tauri webview. No Node sidecar.

Consequences: Existing web tests must still pass; no runtime Node dependency.

## ADR-015: Windows x64 exe only (supersedes ADR-010)
Status: accepted (2026-12-19)

Context: Deliverable is the desktop exe.

Decision: One Windows x64 target. Drop Linux/Docker/server targets and separate worker binaries.
The TS original remains as reference.

Consequences: Verification runs on Windows x64.

## ADR-016: Upgrade existing installs in place
Status: accepted (2026-12-19)

Context: Current Electron users have data in `%LOCALAPPDATA%\MyDay\Data`.

Decision: Reuse the existing data directory layout, open existing `myday.db` and its migration
history, read/write backups, `database-metadata.json`, and DPAPI-encrypted `secure-config`/2FA
secrets compatibly.

Consequences: No data loss on cutover; data migration must be verified against a copy of an
existing data directory.

## ADR-017: Full auth parity on localhost
Status: accepted (2026-12-19)

Context: The API is loopback-only, but login, CSRF, 2FA, and throttling are part of the
contract and security gates.

Decision: Keep exact session/auth/CSRF/TOTP/throttle parity on the loopback API; existing
accounts and 2FA work unchanged.

Consequences: All six security parity gates are proven on the embedded API.

## ADR-018: Same whole-app migration flow, exe end state
Status: accepted (2026-12-19)

Context: Incremental migration without big-bang rewrite.

Decision: Follow the `rust-anything` whole-app flow: `app record` → `app front door` (replay
100%) → per-unit profile/bridge/record/port/build/diff/bench/shadow/gate → obligations check →
`app lift`; final artifact is the single Windows x64 exe. Stop for user go-ahead at each wave
(first after `app record` + front-door replay is 100%).

## ADR-019: Unit bridges build with the MSVC toolchain
Status: accepted (2026-12-21)

Context: rustup's default toolchain is `stable-x86_64-pc-windows-gnu` (the repo's
`.cargo/config.toml` sets `linker = "gcc"` for that target, used by `rust/app` and SQLx/SQLite).
napi-rs on windows-gnu links against MSYS2's `libnode.dll`, which the official Node.js installer
does not ship, so unit bridges could not build. The user chose to install Visual Studio 2022 Build
Tools (C++ workload), installed 2026-12-21 at `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`.

Decision: Run every `rust-anything build` / `diff` / `gate` / `bench` on a unit crate with
`RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc`. The rustup default and `.cargo/config.toml`
stay unchanged.

Consequences: Unit bridges (`*.node`) are MSVC builds that load in the official Node. The target
of the final exe (gnu or msvc) is still open; decide it before `app lift` (Tauri prefers MSVC).
Desktop main-process units (`apps/desktop/src/*`) have no HTTP route, so they cannot be wired into
the API front door; they are wired when the Tauri core exists (wave 11), and until then their
proof is the unit `gate`.

## ADR-020: `common/decorators` ends as an Axum extractor, not a bridged unit
Status: accepted (2026-12-21)

Context: `CurrentUser` (`apps/api/src/common/decorators/current-user.decorator.ts`) only returns
`request.user`; it has no logic of its own, so napi-recorded cases would prove nothing.

Decision: Port it as `CurrentUser(Option<AuthenticatedUser>)`, an Axum `FromRequestParts`
extractor in `rust/app/src/units/decorators.rs` that never rejects and yields `None` when no user
was attached (as the original yields `undefined`). No napi bridge, no unit `record`/`diff`/`gate`.

Consequences: Proof is a unit test now and the HTTP replay of authenticated routes once the auth
unit (wave 6) attaches the user.

## ADR-021: `common/filters` is bridged, then backs an Axum error layer
Status: accepted (2026-12-21)

Context: `http-exception.filter.ts` holds two pure functions (`clientStatusForUnknownException`,
`buildErrorBody`) that decide every error response body, plus the Nest `HttpExceptionFilter` glue.

Decision: Bridge the two pure functions (napi, MSVC per ADR-019), record, port, diff and gate them
like any unit; keep `HttpExceptionFilter` in TS for the bridge. In `rust/app` the gated port backs
an Axum error-response layer (`rust/app/src/units/http_exception_filter.rs`).

Consequences: The functions are proven by the unit gate; the layer is proven by the HTTP replay's
4xx/5xx cases once routes are served by Rust.

## ADR-022: `common/metrics` bridges `MetricsService` as a class, then backs an Axum layer
Status: accepted (2026-12-22)

Context: `metrics.service.ts` holds `MetricsService`, an in-memory counter store that renders
Prometheus text for `GET /api/health/metrics`. `metrics.interceptor.ts` is Nest glue that times
each request and calls `recordHttpRequest` with the matched route pattern.

Decision: Bridge `MetricsService` as a napi class (MSVC per ADR-019), record call sequences,
port, diff and gate it like any unit; keep `MetricsInterceptor` in TS for the bridge. In
`rust/app` the gated port backs shared metrics state plus a tower middleware that mirrors the
interceptor (`rust/app/src/units/metrics.rs`).

Consequences: The class is proven by the unit gate; the middleware is proven by unit tests now
and by the HTTP replay once `GET /api/health/metrics` and other routes are served by Rust.

## ADR-024: `packages/types/src/time.ts` may be up to 20x its size in Rust
Status: accepted (2026-12-22, user decision)

Context: The port of `packages/types/src/time.ts` (`rust/time-rs`) must reproduce
`new Date(string)` exactly, which means V8's date parser (`src/date/dateparser*`, including the
legacy fallback), `Date.UTC`, `TimeClip`, `toISOString` and ICU's `Intl.DateTimeFormat` parts and
time-zone names. No crate reproduces V8's parser or ICU's zone-name set, so the port is about
19.5x the 57 lines the recorded cases ran, over gate's 3x `size` limit.

Decision: Allow the unit `packages/types/src/time.ts` up to 20x (`[[size]]` in
`rust/obligations-decisions.toml`).

Consequences: Gate's `size` check passes for this unit only within 20x. A data file for ICU's
extra zone names was tried and dropped: gate scans included files too (`runtime` check).

## ADR-023: `prisma/` becomes a SQLx SQLite pool (`Db`) with Prisma's connection settings
Status: accepted (2026-12-22)

Context: `PrismaService` extends `PrismaClient` (no logic to bridge); its only helper,
`urlWithUtcTimezone`, is PostgreSQL-only (dropped by ADR-012). Probing the bundled original
(Prisma 5.22) on a copy of the fixture DB showed: a pool of 25 connections (2 x logical CPUs + 1),
`foreign_keys = ON` and `busy_timeout = 5000` on every connection, a missing DB file is created,
`file:` paths are used literally (no percent-decoding: `%20` fails with SQLite error 14), and
`onModuleInit`'s `PRAGMA synchronous = NORMAL` reaches only one connection (the other 24 stay
`FULL`). `journal_mode = WAL` is stored in the file, so it applies to all connections.

Decision: `rust/app/src/units/prisma.rs` holds `Db`, a `sqlx::SqlitePool` opened from
`DATABASE_URL` the way Prisma reads it (strip `file:`, drop a `?…` query, no decoding), with
`create_if_missing`, foreign keys on, busy timeout 5 s, WAL, and 2 x logical CPUs + 1
connections. The user chose (2026-12-22) `synchronous = NORMAL` on every connection, as the
original's comment intends: a deliberate difference from the original's random single
connection, invisible over HTTP.

Consequences: Proof is unit tests against temporary copies of the fixture DB. Data-mapping
quirks (integer timestamps, JSON-encoded lists, booleans) stay with the units that query them.
The throttler unit (`common/throttler`) builds on this pool next.

## ADR-025: Node's `path.win32` lives in `rust/node-path`; `apps/desktop/src/data-dir.ts` may be up to 8x its size in Rust
Status: accepted (2026-12-22, user decision)

Context: The desktop app runs on Windows, where Node's `path` is `path.win32`. The port of
`apps/desktop/src/data-dir.ts` (`rust/data-dir-rs`) must give the same paths as `path.join`,
`path.resolve`, `path.dirname` and `path.isAbsolute`, including Node v26's reserved-device-name and
CVE-2024-36139 rules. `std::path` normalizes differently, and the only crate port (`nodejs_path`
0.0.8) predates those rules. Seven other desktop files use `node:path` (storage, backup-config,
secure-config, main, runtime, runtime-layout, services).

Decision: Port `path.win32` once, line by line from Node v26.15.1 `lib/path.js` on UTF-16 code units,
into the shared crate `rust/node-path` with its own tests against Node's output; desktop units depend
on it. Gate reads path dependencies like the port, so `apps/desktop/src/data-dir.ts` (329 port lines +
533 `node-path` lines, 7.1x) is allowed up to 8x (`[[size]]` in `rust/obligations-decisions.toml`).

Consequences: `data-dir-rs`'s recorded cases prove `join` and `normalize`; `resolve`, `dirname` and
`isAbsolute` rest on `node-path`'s tests. Every later desktop unit that depends on `node-path` carries
its ~533 lines into gate's `size` count and needs its own `[[size]]` decision from the user.

## ADR-026: The desktop local-proxy guard is stricter than the Node proxy in two ways
Status: accepted (2026-12-22, user decision)

Context: `apps/desktop/src/local-proxy.ts` becomes the Axum middleware `local_proxy::guard`
(`rust/app/src/units/local_proxy.rs`), because the final exe serves the API and the web build from
one embedded server. Node decided "is this `/api`?" on `new URL(req.url).pathname` and forwarded that
normalized path, so the API saw the path the check saw. Axum routes on the raw path, so a raw client
could send `/api/../x` or `/api/%2e%2e/x` with a foreign Origin, pass as non-`/api` and still reach an
`/api/{*rest}` handler. Requests outside `/api` also kept client-sent `x-myday-local-token` and
`x-forwarded-*` headers, which in Node only reached Next.js.

Decision: A request is `/api` when its raw path or its normalized pathname is `/api` or under
`/api/`; non-`/api` requests have `x-myday-local-token` and every `x-forwarded-*` header removed.

Consequences: A foreign-Origin request such as `/api/../x` gets the 403 where Node served the web
page; non-`/api` handlers never see those headers. The recorded `isForeignApiOrigin` is unchanged.
Wiring (wave 11) must serve with `into_make_service_with_connect_info::<SocketAddr>()` and bind
127.0.0.1, or `x-forwarded-for` is empty or IPv6 text.

## ADR-027: Rate-limit storage is the in-memory `ThrottlerStorageService`, not `DatabaseThrottlerStorage`

Status: accepted (2026-12-22)

Context: `app.module.ts` gives `ThrottlerModule` `@nestjs/throttler`'s in-memory
`ThrottlerStorageService` when `prisma.isSqlite`, and `DatabaseThrottlerStorage`
(`apps/api/src/common/throttler/`) otherwise. The bundled desktop API does the same, so on
desktop the database storage never runs; its SQLite branch is dead code there.

Decision: `rust/app/src/units/throttler.rs` ports what the desktop runs:
`ThrottlerStorageService` 6.7.1 as `ThrottlerStore` (clock passed in, `f64` times like JS numbers,
including the negative `timeToBlockExpire` it returns for keys that were never blocked) and
`Throttler`, the shared handle with the 60 s idle sweep started on the first hit.
`DatabaseThrottlerStorage` is not ported (ADR-012) and is deleted at cut-over. The library class
cannot be bridged, so `rust/app/tests/throttler/trace.mjs` records 6000 seeded calls on the real
class with a fake `Date.now` into `trace.json`, and a Rust test replays them exactly.

Consequences: Rate limits stay per-process and reset on restart, as in today's desktop app. The
throttler guard (`common/guards`) uses `Throttler` when it is ported. Regenerate the trace if
`@nestjs/throttler` is upgraded.

## ADR-028: `rust/app` builds with the MSVC toolchain

Status: accepted (2026-12-22)

Context: `rust/app` built with rustup's default `stable-x86_64-pc-windows-gnu` and the MinGW gcc
linker from `.cargo/config.toml`. On 2026-12-22 `libgcc.a` vanished from the MinGW install
(`lib/gcc/x86_64-w64-mingw32/16.1.0/`) and every link failed with "cannot find -lgcc". A copy from
the same install fixed it, but the user chose to stop depending on MinGW. Unit crates already use
MSVC (ADR-019), Visual Studio 2022 Build Tools are installed, and Tauri prefers MSVC, which was
the open question ADR-019 left for the final exe.

Decision: `rust/app/rust-toolchain.toml` pins `stable-x86_64-pc-windows-msvc`, so every cargo
command run in `rust/app` uses it without `RUSTUP_TOOLCHAIN`. The bundled SQLite
(`libsqlite3-sys`) compiles with MSVC `cl.exe`. The rustup default and the repo's
`.cargo/config.toml` (gnu-only settings) stay unchanged. The exe path stays
`rust/app/target/debug/run-original-api.exe`.

Consequences: The final exe target is MSVC. `rust/app` no longer needs MinGW gcc. Building
`rust/app` needs the VS 2022 Build Tools C++ workload.

## ADR-029: The analytics worker is a tokio task on `Db`, proven by a recorded worker trace

Status: accepted (2026-12-22)

Context: `workers/analytics/src/index.ts` exports nothing and only talks to Prisma, so it cannot
be bridged. ADR-013 already makes it a tokio task with the same poll and queries. Today's desktop
app does not start this worker (it spawns only the reminders worker); ADR-013 adds it to the exe.
Its `zonedDayRange` is the same code as `packages/types/src/time.ts`'s, already gated in
`rust/time-rs`.

Decision: `rust/app/src/units/analytics.rs` has `snapshot(db, now)` and `spawn(db)` (snapshot at
start, then every 24 h; failures logged and retried). It compiles the gated `rust/time-rs` port
in with `#[path]`, and `rust/app/src/main.rs` declares the shared `js` helpers at the crate root
(every generated `js.rs` is identical). SQL matches Prisma 5.22 on SQLite: dates bound as INTEGER
epoch ms, `ON CONFLICT (userId, period, periodStart)` updates only the four counts, new rows get a
cuid-shaped id and `computedAt` from the real clock. `completionRate` is rounded to 16
significant digits before it is stored, because Prisma's engine stores fractional `Float`s that
way (measured on about 2200 values). Proof: `rust/app/tests/analytics/trace.mjs` runs the real
worker file unchanged (preload: frozen `Date`, the bundled SQLite Prisma client) on fixture copies
for 60 seeded scenarios. It writes the resulting `analytics_snapshots` rows to `trace.json`, and a
Rust test replays every run exactly.

Consequences: Log text of a failed snapshot is SQLx's or the time port's message, not Prisma's.
Rows written as TEXT dates by other code compare as SQLite compares mixed types, the same as with
Prisma. `jiff` is now a `rust/app` dependency. Regenerate the trace if Prisma or the worker
changes.

## ADR-030: `apps/api/src/common/sqlite-compat.ts` may be up to 9x its size in Rust

Status: accepted (2026-12-23, user decision)

Context: `rust/sqlite-compat-rs` ports `decodeNumberArray` and `encodeJsonValue`, which lean on
JS's built-in `JSON.parse` and `JSON.stringify`. To match them exactly the port carries its own
UTF-16 JSON validator (lone surrogates inside strings, `1e400` as Infinity, `-0`, unbounded
nesting) and a serializer for the bridge's markers (undefined skipped or `null`, NaN/Infinity as
`null`, `-0` as `0`, BigInt throws, Date `toJSON`, Buffer `toJSON`, Uint8Array index keys,
RegExp/Map/Set as `{}`). serde_json rejects lone-surrogate escapes and `1e400` and recurses on
nesting, so it cannot replace them exactly. The port is 357 lines for the 40 lines the cases ran
(8.9x), over gate's 3x `size` limit.

Decision: Allow the unit `apps/api/src/common/sqlite-compat.ts` up to 9x (`[[size]]` in
`rust/obligations-decisions.toml`).

Consequences: Gate's `size` check passes for this unit only within 9x. `decodeJsonValue`
(generic over `T`) is not bridged; the app glue handles it.

## ADR-031: Pure helper files in `apps/api/src/common/` end as scaffold bridges

Status: accepted (2026-12-23, user decision)

Context: `api-response.ts`, `cookies.ts` and `sudo.ts` are small pure helpers used by the
controllers, guards and services ported later. `sqlite-compat.ts` was done as a scaffold bridge
(ADR-030).

Decision: Each of these three files is bridged with `--end-state scaffold`, recorded, ported in
`src/port.rs` and gated; the gated port is then compiled into `rust/app` with `#[path]` (using
the crate-root `js` helpers). No need to ask again per file.

Consequences: Proof per file is the unit gate; the app copy is the same source file.

Amended 2026-12-23 (user decision): `sudo.ts` is an exception. rust-anything refuses to bridge it
because `isSudoFresh` checks `instanceof Date`, so it has no unit crate and no gate.
`rust/app/src/units/sudo.rs` is written directly and proven by a Rust test that replays 653 results
recorded from the original (`rust/app/tests/sudo/sudo.{mjs,json}`). Date strings and invalid dates are
not ported: every caller passes Prisma's `DateTime?`. In `api-response.ts`, the gate covers only
`parsePaging`; `paginated` is generic, so `rust/app/src/units/api_response.rs` has its own version,
proven by 441 recorded outputs (`rust/app/tests/api-response/paginated.{mjs,json}`). Both tests fail if
the original file changes.

## ADR-032: `rust/app`'s HTTP client uses rustls with Mozilla roots

Status: accepted (2026-12-23)

Context: `rust/app` depended on `reqwest` with `default-features = false` and no TLS feature, so
every `https://` request failed. The ai-config port's provider test (`testAiProvider`) therefore
called OpenAI's default endpoint unreachable. The user chose to turn TLS on. Node's `fetch`
(undici) uses OpenSSL with Node's bundled Mozilla CA store, ignores the Windows certificate store
by default, and speaks HTTP/1.1.

Decision: `reqwest` gets the `rustls-tls` feature: rustls on the `ring` provider (builds with
MSVC; no cmake or NASM, unlike `aws-lc-rs`) with the `webpki-roots` Mozilla set, the closest match
to Node's bundled store. `http2` stays off, like undici. No `native-tls`/schannel and no OS roots.

Consequences: `https` providers are reachable. The trusted set follows the `webpki-roots` crate
version, not Node's: a CA added to or removed from one before the other gives a different
verdict. A private CA or a TLS-inspecting proxy is refused, as in Node without
`NODE_EXTRA_CA_CERTS`. Any later `reqwest` user in `rust/app` gets the same TLS setup.

## ADR-033: `apps/desktop/src/secure-config.ts` may be up to 4.5x its size in Rust

Status: accepted (2026-12-24, user decision)

Context: `rust/secure-config-rs` ports `loadOrCreateSecureSecrets`, `saveSecureSecrets` and
`maskApiKey` through the shim `apps/desktop/src/secure-config.bridge.ts`. A corrupt
`local-secrets.json` makes `JSON.parse` throw out of `loadOrCreateSecureSecrets` uncaught, so the
port carries a UTF-16 `JSON.parse` that reproduces V8's `SyntaxError` texts (token classes,
positions with line and column, the 10-character context window, the `"NaN" is not valid JSON`
cases). It also reproduces `Buffer.from(payload, 'base64')` on any JSON value (Node's lenient
base64, arrays and array-likes through `ToNumber` and modulo 256), the object spread
`{ aiApiKey: '', ...JSON.parse(decrypted) }` in V8 key order, and `JSON.stringify` with and
without indent (iterative, with the `RangeError` Electron 45 throws at an indented depth of
3884), and a `Clone` and `Array.prototype.join` that loop instead of recursing, so a deep file
cannot overflow the stack. No crate gives V8's messages. The port is 955 lines for the 208 lines
the cases ran (4.6x before gate's 50-line allowance, within 4.5x x 208 + 50 = 986; the shim
counts), over gate's 3x `size` limit. Behavior is exact: 926/926 cases and the held-out check.

Decision: Allow the unit `apps/desktop/src/secure-config.bridge.ts` (the bridge for
`secure-config.ts`) up to 4.5x (`[[size]]` in `rust/obligations-decisions.toml`).

Consequences: Gate's `size` check passes for this unit only within 4.5x.

## ADR-034: A `Local State` that cannot hold the key means no keystore, not Electron's unsaved key

Status: accepted (2026-12-24, user decision)

Context: When the root of `<userData>\Local State`, or its `os_crypt` entry, is not a JSON
object, Electron 45 makes an AES key it cannot store and uses it for that run only. Whatever it
seals then is unreadable at the next start, and `saveSecureSecrets` overwrites
`secure-config.json` with it, so the user's saved secrets (the AI API key) are lost. The port's
rule is to keep behavior, bugs included; this is a behavior difference, so it needs the user's
yes.

Decision: Keep the safer behavior in `rust/app/src/units/secure_config.rs`: the keystore is
unavailable for that run. Secrets go to the plaintext fallback (F-D5), no AI key can be saved,
and the existing `secure-config.json` stays untouched and readable once `Local State` is
repaired. The recorded port (`rust/secure-config-rs`) is not affected: the keystore is an effect
of the app unit, outside the gate's cases.

Consequences: A known, accepted difference from Electron, documented in the module docs of
`secure_config.rs` and in `rust/MAP.md`. No `known-diffs.jsonl` entry is needed. While
`Local State` is damaged the app runs on other CSRF and TOTP secrets, so TOTP data made with the
saved key cannot be read then, and TOTP data made then cannot be read after the repair. The repair
must restore the original `os_crypt.encrypted_key`: deleting `Local State` makes a new key, which
cannot open the saved secrets. Test: `a_damaged_local_state_keeps_the_saved_secrets`.
