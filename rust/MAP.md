# My Day — Whole-App Rust Migration Map

State as of 2026-12-19. Kept current between sessions; see `DECISIONS.md` for the ADRs and
`GLOSSARY.md` for domain terms.

## Goal

Ship My Day as **one self-contained Windows x64 executable**: a Tauri v2 desktop app whose Rust
core embeds the HTTP API (Axum on a random 127.0.0.1 port), the SQLite database (existing
`prisma/desktop/schema.prisma`, unchanged), the background workers (tokio tasks), and the static
web UI in the Tauri webview. The user needs no Node.js, PostgreSQL, Docker, or server host.

`apps/web` stays TypeScript (built as a static export bundled into the exe). The TypeScript
original (`apps/api`, `workers/*`, `apps/desktop`, Prisma) is kept as reference only.

## Flow (whole-app.md)

1. Create `rust/` with MAP.md + DECISIONS.md; grill the user in rounds; record ADRs. **Done.**
2. `rust-anything app record` the running app (HTTP endpoints + worker jobs + desktop IPC).
3. `rust-anything app front door`: Rust entry point delegates un-ported units to the TS original.
4. Per unit: `profile` → `bridge` → `record` → write Rust port (`src/port.rs`) → `build` →
   `diff` → `bench` → `shadow` → `gate`. A unit is done only when `gate` passes.
5. `rust-anything obligations <repo> --check` lists nothing, then `app lift` to a standalone
   Rust binary. Update MAP.md and claim one unit at a time.

## Scope

### In scope

| Area | Source | Notes |
|---|---|---|
| HTTP API | `apps/api/src/**` | NestJS controllers/services/guards/filters; all ported to Axum |
| Workers | `workers/{reminders,analytics,notifications}/src/index.ts` | Run as tokio tasks inside the exe; no separate processes |
| Data layer | `prisma/desktop/schema.prisma`, `prisma/desktop/migrations/**` | SQLite via SQLx; schema and migrations unchanged |
| Desktop main-process core | `apps/desktop/src/**` | services, local-proxy, storage, secure-config, ai-config, backup-config, data-dir, ipc-security, runtime, runtime-layout, main, preload — ported into the Tauri core |
| Shared types | `packages/types/**` | Reference only; Rust defines matching wire types |
| Web UI bundling | `apps/web/**` | Stays TypeScript; minimal adjustments so `output: 'export'` produces static assets embedded in the exe |

### Dropped / out of scope

- **PostgreSQL / server deployment** — dropped for the exe (ADR-012). `prisma/schema.prisma`,
  `docker-compose.yml`, Dockerfiles and server hosts stay as reference only.
- **Separate worker binaries / Linux targets** — dropped (ADR-013, ADR-015).
- **`workers/synchronization`** — no-op stub, not ported (ADR-013).
- **`apps/web` rewrite** — stays TS (static export only), as do `packages/ui`,
  `packages/api-client`, `apps/desktop/scripts`, `scripts/`.

## Security parity gates (must hold; `gate` + recorded cases prove each)

1. Project-role authorization (project membership/role checks on project-scoped resources)
2. Per-account login throttle (account bucket: `ACCOUNT_THROTTLER_LIMIT=20`, `TTL=900_000ms`)
3. Push-endpoint SSRF allowlist (HTTPS only; allowlisted push hosts; reject private/loopback/link-local/metadata)
4. `TRUST_PROXY` validation (`parseTrustProxy`: false/true/hop-count 1-100/IP/CIDR; reject `/0`)
5. Atomic 2FA consumption (`totpLoginChallenge` one-shot + conditional `totpLastCounter` / backup code claim in one transaction)
6. AA-corrected behavior unchanged

All six hold on the embedded loopback API even though the app is local-only (ADR-017).

## Units (from `analyze --whole-app`, adjusted to the exe scope)

| Wave | Unit(s) | LOC | State |
|---:|---|---:|---|
| 0 | `apps/api/src/common/decorators/`, `common/filters/`, `common/metrics/`, `common/throttler/`, `prisma/`, `tags/dto/`, desktop `data-dir.ts`, `ipc-security.ts`, `local-proxy.ts`, workers `analytics`, `notifications`, `reminders`, `packages/types/src/{common,enums,time}.ts` | | open |
| 1 | `apps/api/src/common/`, desktop `{ai-config,backup-config,runtime,secure-config,storage}.ts`, `packages/types/src/{activity,analytics,briefing,event,events,habit,integration,message,note,project,reminder,tag,task,user}.ts` | | open |
| 2 | `apps/api/src/{activity,app.setup.ts,env.validation.ts,health,mail,notifications/dto,projects/dto}/`, desktop `{preload,runtime-layout,services}.ts`, `packages/types/src/ai.ts` | | open |
| 3 | desktop `main.ts`, `packages/types/src/index.ts` | | open |
| 4 | `apps/api/src/common/validators/`, `packages/api-client/src/{http,types}.ts` | | open |
| 5 | API DTOs: `ai`, `auth`, `calendar`, `habits`, `notes`, `reminders`, `tasks`, `time-entries`, `users`; `packages/api-client/src/client.ts` | | open |
| 6 | `apps/api/src/auth/` + `common/guards/` + `users/` (tangled: one piece); `packages/api-client/src/index.ts` | 1365 | open |
| 7 | API modules: `analytics`, `briefing`, `calendar`, `emails`, `integrations`, `messages`, `notes`, `notifications`, `projects`, `push/` + `push/dto/` (tangled), `reminders`, `search`, `tags`, `tasks`, `time-entries` | | open |
| 8 | `apps/api/src/habits/` | 451 | open |
| 9 | `apps/api/src/ai/` | 316 | open |
| 10 | `apps/api/src/app.module.ts` | 75 | open |
| 11 | Rust app entry (`Tauri + Axum + tasks` replacing `apps/api/src/main.ts` and desktop boot) | 25 | open |

Notes:
- Units keep their `open` state until their ADR-blocking work is wired; the data layer is SQLite
  only (no Postgres port), and the desktop proxy is replaced by the embedded Axum server in the
  final exe (unit still recorded for behavior parity: foreign-origin guard, token handling).
- `apps/web` static-export adjustments are TS-side build work, not a Rust port unit.

## Open questions

None — grilling rounds 1 and 2 are settled (ADR-001 … ADR-018).

## Claims

claimed by session "Workflow start skills review (fork)" 2026-12-24 — Wave 1
`packages/types/src/{activity,analytics,briefing,event,events,integration,message,reminder,user}.ts` (`habit.ts` holds
functions and is its own unit). Paths: `rust/app/src/units/types/`. End state: serde wire types, as `task.ts`.
State 2026-12-24: DONE (no gate: types only). Every interface and literal union of the nine files, proven by
`types::ts_check`, which now also reads inline objects, `Array<{..}>`, `Record<string, unknown>` and nested interfaces, and
by the new `check_literals` (unions). `common::JsNumber` prints whole rates like JS (`1`, not `1.0`). Types holding
credentials have no `Debug`. Not ported: `IntegrationProvider`, `CalendarSyncProvider`, `MessagingProvider` (contracts with
methods; integrations unit). For the route units (waves 6, 7), found by reading, not run: the services send other shapes
than these types: briefing `stats` keys and `date`; `createdAt` on time entries, messages and emails; `retryCount` and
`lastError` on reminders; `emailVerified` on register and sign-in; email `to` as JSON text on SQLite (a bug in the TS app).
Each is in its file's module docs: port what the service sends. For wave 5: `null` for an optional field that is not
nullable reads as absent here, so DTO validation must decide. Tests: `cargo test` 160 passed, 2 ignored; clippy
`-D warnings` and build clean (MSVC). Replay not run. No fresh-agent review. Claim released.

claimed by side session "ai-config port" 2026-12-24 17:10 — Wave 1
`apps/desktop/src/storage.ts` (397 lines; database metadata, storage info, backups: create, list, verify, restore, prune;
SQLite file check, link-entry guard). Paths: `rust/storage-rs/`, `rust/app/src/units/storage.rs`, one `pub mod` line, a new
shim `apps/desktop/src/storage.bridge.ts` (deleted at cut-over). End state: scaffold (user choice). State: claimed, in progress.

claimed by side session "rust-port wave1 types" 2026-12-24 18:08 — Wave 1
`packages/types/src/note.ts` (43 lines; 4 interfaces). Paths: `rust/app/src/units/types/note.rs`, one `pub mod`
line and one sample in `types/mod.rs`. End state: serde wire types, as `task.ts`.
State 2026-12-24: DONE (no gate: types only). `Note`, `CreateNoteInput`, `UpdateNoteInput`, `NoteFilterParams`,
proven by `types::ts_check`; `Note` serializes keys in the original's order (Prisma columns, then `tagIds`, as
`notes.service.ts` sends). Tests: `cargo test` 135 passed, 2 ignored; clippy `-D warnings` and build clean (MSVC);
replay 344/344 (fallback 100%). No fresh-agent review. Claim released.

claimed by side session "rust-port wave1 types" 2026-12-24 01:59 — Wave 1
`packages/types/src/tag.ts` (14 lines; 2 interfaces). Paths: `rust/app/src/units/types/tag.rs`, one `pub mod`
line in `types/mod.rs`. End state: serde wire types, as `task.ts`.
State 2026-12-24: DONE (no gate: types only). `Tag`, `CreateTagInput`, proven by `types::ts_check`; `Tag`
serializes keys in the original's order. Tests: `cargo test` 127 passed, 1 ignored; clippy `-D warnings` and build
clean (MSVC); replay 344/344 (fallback 100%). No fresh-agent review. Claim released.

claimed by side session "rust-port wave1 types" 2026-12-24 01:35 — Wave 1
`packages/types/src/project.ts` (50 lines; 5 interfaces). Paths: `rust/app/src/units/types/project.rs`,
`rust/app/src/units/types/mod.rs` (one `pub mod` line + two samples). End state: serde wire types, as `task.ts`.
State 2026-12-24: DONE (no gate: types only). `Project`, `ProjectMember`, `CreateProjectInput`, `UpdateProjectInput`,
`ProjectFilterParams`, proven by `types::ts_check`; `progress_percent` prints like JS (`50`, not `50.0`).
For wave 7 (`projects`): the original's routes do NOT send this `Project` shape. `projects.service.ts` sends the Prisma
columns, `progress` and `taskStats`, no `progressPercent` or `tagIds`; port what the service sends. The web projects page
reads `progressPercent` (a bug in the TS app, found by reading, not run). Tests: `cargo test` 125 passed, 1 ignored;
clippy `-D warnings` and build clean (MSVC); replay 344/344 (fallback 100%). No fresh-agent review. Claim released.

claimed by side session "rust-port wave1 types" 2026-12-24 01:27 — Wave 1
`packages/types/src/task.ts` (70 lines; 5 interfaces, no functions). Paths: `rust/app/src/units/types/task.rs`,
`rust/app/src/units/types/mod.rs` (one `pub mod` line + a test helper). End state: serde wire types (MAP scope,
ADR-001), proven by Rust tests against the TS source.
State 2026-12-24: DONE (no gate: types only, nothing to bridge or record). `Task`, `TaskComment`, `CreateTaskInput`,
`UpdateTaskInput`, `TaskFilterParams`. `x?: T | null` is `Option<Option<T>>` (an update with `null` clears the
column); `x: T | null` is required on input; `Task` serializes keys in the original's order (Prisma columns, then
`tagIds`). `types::ts_check::check::<T>(file, interface)` (cfg(test), in `types/mod.rs`) holds a type to its TS
interface (keys, required, nullable): reuse it for the other types files, adding new TS type names to `sample`.
Left for the route units: durations are `i64` (DB `Int`), so a fractional number is refused here; DTO validation
(wave 5) decides what a request may hold. Tests: `cargo test` 123 passed, 1 ignored; clippy `-D warnings` and
build clean (MSVC); replay 344/344 (fallback 100%). No fresh-agent review. Claim released.

claimed by side session "ai-config port" 2026-12-24 — Wave 1
`apps/desktop/src/secure-config.ts` (115 lines; `saveSecureSecrets`, `loadOrCreateSecureSecrets`, `maskApiKey`: per-install
secrets under Electron `safeStorage`/DPAPI, plaintext fallback F-D5). Paths: `rust/secure-config-rs/`,
`rust/app/src/units/secure_config.rs`, one `pub mod` line, a new shim `apps/desktop/src/secure-config.bridge.ts` (deleted at
cut-over). End state: scaffold (user choice).
State: DONE 2026-12-24. Gate passed, exact: 926/926 cases, held-out 79 fresh + 100 perturbed; size 955 lines (4.6x of 208
before gate's 50-line allowance) allowed up to 4.5x by ADR-033 (user decision). The port reproduces V8's `JSON.parse`
SyntaxError texts, `Buffer.from` on any payload value, the spreads, and `JSON.stringify` (iterative, with Electron 45's
indented `RangeError` depth 3884); `Clone`, `Drop` and `join` loop. `rust/app/src/units/secure_config.rs` compiles the
port: `Live` effects are the settings files (Node fs errors), the keystore as Chromium OSCrypt (`<userData>\Local State`
`os_crypt.encrypted_key` = DPAPI-sealed AES-256 key; `v10` + nonce + AES-GCM; legacy data by DPAPI), `ring` for AES and
random. New deps in rust/app: `ring` 0.17 (already in the lockfile via rustls) and `windows-sys` 0.61 features
`Win32_Foundation`, `Win32_Security_Cryptography` (Windows only); the first `unsafe` in rust/app (DPAPI calls, SAFETY
comments). Checked against Electron 45.7.0 (cached official zip, scratch `userData`): two-way encrypt/decrypt, a key made
by Rust, and how each damaged `Local State` is settled (`local_state_is_settled_as_electron_45_does`). `userData` is
`%APPDATA%\@my-day\desktop` in every packaged build. Fresh review: deep nesting, hex `ToNumber`, array-like lengths,
Local State recovery, read errors, DPAPI empty blob and stderr were fixed with cases or tests; documented differences: no
keystore where Electron would use an unsaved key (`Local State` root or `os_crypt` not an object; accepted by the user 2026-12-24, ADR-034), per-`Live` key,
`errno`/`path` not on fs errors, no keystore off Windows. Tests: rust/app `cargo test` 133 passed, 2 ignored. Claim released.

claimed by side session "ai-config port" 2026-12-23 16:30 — Wave 1
`apps/api/src/common/transforms.ts` (7 lines; `toArray`) and `apps/api/src/common/validation.ts` (24 lines;
`flattenValidationErrors`, `validationExceptionFactory`: the VALIDATION_ERROR envelope). Paths: `rust/transforms-validation-rs/`,
`rust/app/src/units/{transforms,validation}.rs`, two `pub mod` lines, a new shim
`apps/api/src/common/transforms-validation.bridge.ts` (deleted at cut-over). End state: scaffold (user choice).
State: DONE 2026-12-23. Gate passed, exact, no loosening: 716/716 cases, held-out 24 fresh + 50 perturbed, size 232/248.
The port follows V8 own-key order for `Object.values(constraints)` and for objects `toArray` returns (array-index keys first),
works on UTF-16 strings, and flattens iteratively. `rust/app/src/units/validation.rs` compiles the port and gives
`flatten_validation_errors` and `validation_exception` (`HttpError` 400); `transforms.rs` gives `to_array` and
`query_values` (Express 5.2.1 `simple` query parser). Fresh review: the `parent` and RegExp findings were fixed and recorded;
left and documented: the original throws `RangeError` (a 500) past about 2000-2500 levels while the port gives the 400, and
a lone surrogate in a `toArray` object key (bridge only). Claim released.

claimed by side session "ai-config port" 2026-12-23 15:45 — Wave 1
`apps/desktop/src/backup-config.ts` (46 lines; exports `DEFAULT_BACKUP_CONFIG`, `loadBackupConfig`, `saveBackupConfig`).
Paths: `rust/backup-config-rs/`, `rust/app/src/units/backup_config.rs`, one `pub mod` line in `rust/app/src/units/mod.rs`,
a new shim `apps/desktop/src/backup-config.bridge.ts` (fs exports; deleted at cut-over). End state: scaffold (user choice).
State 2026-12-23: DONE. Gate passed, comparison exact, no loosening: diff 1070/1070 with `--messages` (381 edge inputs from
`inputs/gen-edge.mjs`: every JSON value class for each field, tampered files incl. BOM, invalid UTF-8, lone surrogates,
dup keys, `__proto__`, deep nesting; every number class for `retentionCount`; write failures), held-out pass, size
561/569. The port reuses the ai-config port's UTF-16 `JSON.parse`. App side `backup_config.rs`: `Live` on
`settings/backup-config.json` through `ai_config::{read_like_node, write_like_node}` (shared Node-like fs access), 2
tests compared with the gated in-memory run. Fresh-agent review: 5321 fuzzed inputs, 0 behavior differences; fixed in
both ports: duplicate-key lookup was quadratic (an 80k-key file took 6.7 s, Node 32 ms; now hashed, 200k keys in a test)
and a file longer than V8's longest string (`ERR_STRING_TOO_LONG`, caught: defaults) now gives defaults too; fixed in
the shared fs helpers: errors follow libuv's Windows table by OS code (`ERROR_INVALID_NAME` -> ENOENT, a missing network
share -> `UNKNOWN: unknown error`). Left, documented in `ai_config.rs`: close errors are ignored; the path in a message
is shown as built, not `path.join`-normalized. Not ported: `validateBackupConfig` (`main.ts`, wave 3). 114 app tests
pass (1 ignored: needs the internet), clippy clean. Not wired: Tauri `backup:*` commands and the scheduler (wave 11).
Gate (from `rust/backup-config-rs`, MSVC toolchain): `rust-anything gate .
"--node-arg=--env-file=<abs>/rust/backup-config-rs/tsx.env" "--node-arg=--import=file:///<abs>/node_modules/tsx/dist/loader.mjs"`.
Also re-gated `rust/ai-config-rs` after the shared parser fix: 3878/3878 exact, size 1028/1031. Claim released.

claimed by side session "report what is left" 2026-12-23 14:56 — Wave 1
`apps/api/src/common/cookies.ts` (39 lines; cookie names and `__Host-` readers) and `apps/api/src/common/sudo.ts`
(9 lines; `SUDO_FRESH_MS`, `isSudoFresh`, the step-up window). Paths: `rust/cookies-rs/`, `rust/sudo-rs/`,
`rust/app/src/units/{cookies,sudo}.rs`, two `pub mod` lines. End state: scaffold (ADR-031) for `cookies.ts`.
State 2026-12-23: both DONE. `cookies.ts` (gate passed, exact, no loosening): diff 928/928 with `--messages` (524 edge
inputs: `inputs/gen-edge.mjs`, since generated inputs never use the real cookie names), 100% line coverage, held-out
pass, fuzz 8464/8464, size 2.6x. The readers return `Value` so a lone-surrogate cookie crosses the bridge exactly. App side
`cookies.rs`: `read_session_cookie(&Map)` / `read_csrf_cookie(&Map)` take cookie-parser's result and pass only string
values to the port, so a client's `j:{"$utf16":[97]}` JSON cookie is not read as a bridge marker (Node: an object, skipped).
`sudo.ts` DEVIATES from ADR-031: rust-anything refuses to bridge it (`isSudoFresh` checks `instanceof`), so there is no
`rust/sudo-rs` and no gate. `sudo.rs` has `is_sudo_fresh(Option<i64>, now_ms)`, proven by 653 rows recorded from the
original (`rust/app/tests/sudo/sudo.{mjs,json}`: both window edges +-1 ms, future times, epoch 0, the Date limits). Date
strings and invalid dates, which the original accepts, are not ported: every caller passes Prisma's `DateTime?`.
Neither is used by a route yet (wave 6 auth and guards).
Fresh-agent review 2026-12-23: no fail-open bug (60,000 random `Cookie` headers and 50,006 sudo cases equal, apart from a
lone-surrogate `j:` cookie, which is no bypass). Fixed: `is_sudo_fresh` takes `EpochMs` (plain integers in seconds would make
the window a week); the four cookie names are asserted literally; `sudo.json` holds the source's hash and the test fails if
`sudo.ts` changes. Gate re-run, passed. For the ports that follow:
(1) wave 2 `app.setup.ts` needs a cookie parser equal to cookie-parser 1.4.7: the FIRST duplicate wins (`Map::insert` in a loop
keeps the last, another identity) and an empty first one counts; `j:"x"` is `x`; `j:5`/`j:{…}` are not strings; `j:0`, `j:null` and
broken JSON stay text. Record goldens from the real parser. (2) Never `enable` the `cookies-rs` bridge: a real Express request is
cyclic and throws `RangeError: Maximum call stack size exceeded`. (3) Prisma also reads TEXT dates in `sudoVerifiedAt`; an `i64`
column decode refuses them (fails closed). (4) `readCsrfCookie` has no caller: `CsrfGuard` checks the header's HMAC.
109 app tests pass (1 ignored, not of these units), build and clippy clean, replay 344/344 (fallback 100%). Gate command:
`RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc rust-anything gate rust/cookies-rs`. Claim released.

claimed by side session "ai-config port" 2026-12-23 — Wave 1
`apps/desktop/src/ai-config.ts` (148 lines; exports `DEFAULT_AI_CONFIG`, `OPENAI_BASE_URL`, `isAllowedAiBaseUrl`,
`sanitizeAiBaseUrl`, `loadAiConfig`, `saveAiConfig`, `aiEnv`, `testAiProvider`; the AI base-URL allowlist is a
security gate). Paths: `rust/ai-config-rs/`, `rust/app/src/units/ai_config.rs`, one `pub mod` line in
`rust/app/src/units/mod.rs`, a new shim `apps/desktop/src/ai-config.bridge.ts` (fs/fetch exports; deleted at
cut-over). End state: scaffold bridge (user choice).
State 2026-12-23: DONE. Gate passed, comparison exact, no loosening: diff 3878/3878 with `--messages` (1730 edge inputs
from `inputs/gen-edge.mjs`: hostile URLs incl. IPv4/IPv6 spellings, IDN, `user:pass@`, trailing dots, case, private
IPs, `xn--` hosts, lone surrogates; config files incl. BOM, invalid UTF-8, deep nesting, dup keys), held-out pass,
size 1031/1031 (at the limit). The shim runs load/save on real temp files and testAiProvider on a fake fetch that
builds a real `new Request` (undici's URL, credential and header checks). Port: JS-exact JSON.parse/stringify, UTF-16
strings, the policy on the `url` crate plus a retry that reproduces ada skipping Punycode checks on all-ASCII hosts
(`https://xn--a.com` allowed, as in Node), after dropping tab/LF/CR like the URL parser. App side `ai_config.rs`:
`Live` effects (std::fs with libuv's Windows error mapping incl. EPERM on a hidden/system file; reqwest set up like
undici: default headers, no Referer, 20 redirects, credentialed and scheme-only redirects refused, 1xx and
unfollowed redirects as network errors); 9 unit tests incl. a real local HTTP server compared with the gated run.
108 app tests pass, clippy clean. Fresh-agent review: 6 findings; fixed tab/LF/CR inside `xn--` (port, new cases) and
the Live fs/HTTP ones; documented the rest in `ai_config.rs`. Risks needing user decisions: (1) cases recorded on
Node 26 (ada 4.1.1), the app ships Electron 45 = Node 24 (ada 4.0.0): the reviewer found 5767 differing verdicts in
1.18M https URLs (none http, so the loopback-only rule holds); (2) a non-ASCII host label over 1000 code points: Node
allows (up to ~3277), the `idna` crate refuses (reachable only from a hand-edited config file; recording it needs a
known-diff); (3) resolved 2026-12-23 by the user: `reqwest` now has `rustls-tls` (ADR-032; Mozilla `webpki-roots`, no OS store);
(4) hyper is laxer than undici with broken servers (CL+TE, bare LF, 100-continue). Not wired: Tauri `ai:*` commands
(wave 11). Gate (from `rust/ai-config-rs`, MSVC toolchain): `rust-anything gate .
"--node-arg=--env-file=<abs>/rust/ai-config-rs/tsx.env" "--node-arg=--import=file:///<abs>/node_modules/tsx/dist/loader.mjs"`.

claimed by side session "ownership service" 2026-12-23 — Wave 1
`apps/api/src/common/ownership.service.ts` (`OwnershipService`, 50 lines, spec `ownership.service.spec.ts`;
security parity gate #1: `assertOwnedTask`, `assertOwnedEvent`, `assertOwnedTags`, `assertProjectMembership`,
`assertOwned`). Paths: `rust/app/src/units/ownership.rs`, `rust/app/tests/ownership/`, one `pub mod` line in
`rust/app/src/units/mod.rs`. End state: async functions on `Db` (ADR-023) returning 400 `HttpError` (ADR-021); no
napi surface (async + Prisma), proven by Rust tests on fixture copies against a Prisma golden.
State 2026-12-23: DONE (no gate: no napi surface; proof = Rust tests against a Prisma golden). `ownership.rs`:
`assert_owned_task`, `assert_owned_event`, `assert_project_membership`, `assert_owned_tags`, `assert_owned(&OwnedIds)`
on `&Db`, failing with `HttpError::http(400, { message, error: 'Bad Request', statusCode: 400 })` (exact messages;
the filter sends `VALIDATION_ERROR`) and DB errors as `HttpError::unknown` (500). SQL and binds are Prisma's:
findFirst ``SELECT `main`.`tasks`.`id` … WHERE (id = ? AND userId = ?) LIMIT ? OFFSET ?`` bound `[id, userId, 1, 0]`
(`project_members`: `projectId` first); count ``SELECT COUNT(*) FROM (SELECT … IN (?,…)) LIMIT ? OFFSET ?) AS `sub` ``
bound `[userId, …ids, -1, 0]`, ids de-duplicated in first-seen order (`IndexSet` = `new Set`), empty list = no
query. Golden `rust/app/tests/ownership/prisma-ownership.{mjs,json}`: the real compiled class the desktop bundles
(`apps/desktop/resources-stage/api/dist/common/ownership.service.js`, same logic as source; no shim in `apps/`)
with the bundled SQLite Prisma 5.22 client on a seeded fixture copy; 77 cases + 4 race tallies. Facts: ids compare
BINARY (case, trailing space, NFC/NFD differ; `%`/`_` literal; embedded NUL matches only itself); owning a project
without a `project_members` row fails; `assertOwned` skips `''` ids (JS falsy); Prisma never splits the `IN` list:
up to 249997 ids pass, 249998+ fail `too many SQL variables` (500). SQLx's SQLite allows only 32766 binds, so the
port counts > 32763 distinct ids in disjoint chunks inside one read transaction (same outcomes at every size, other
SQL only past 32763) and returns the same 500 past Prisma's limit without a query. `assertOwned`'s `Promise.all`
is nondeterministic in the original (with task+event+project failing, each won 18–60 % of 1000 sequential and
1000 concurrent runs); the port runs the checks concurrently (`join_all`) and returns the first error in array
order (task, event, project): always one of the original's answers. `assertOwned` has no callers today (spec
only). Tests 8/8 (golden replay, SQL/binds, races, 400 body, DB 500, spec cases, SQLx limit, empty ids); full
`cargo test` 93/93; clippy `-D warnings` clean; MSVC; 3 manual mutations (chunk size +1, empty-id skip, LIMIT
bind) all fail tests. Fresh review: no bugs; fixed: bind values shared by port and test (were modelled), checks
concurrent, existence-only fetch, 32763/32764 cases, doc fixes. Risks left: DB error text is SQLx's, not Prisma's
(500 body hides it; stderr only); a JSON body with lone-surrogate ids cannot reach Rust as `&str` (serde rejects),
while Node accepts it (cuid DTO validation rejects such ids first); the probe takes minutes (seeds 250001 tags; run time not measured).
Not wired: callers are wave 7 services (calendar, notes, reminders, tasks, time-entries). Claim released.

claimed by side session of "Continue Rust port" 2026-12-23 — Wave 1
`apps/api/src/common/api-response.ts` (30 lines; exports `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `parsePaging`,
`paginated`). Planned paths: `rust/api-response-rs/`, `rust/app/src/units/api_response.rs`, one `pub mod` line.
Taken over after the claim lapsed (>2h) by side session "report what is left" 2026-12-23 04:03 (user go-ahead).
State: DONE 2026-12-23 (gate passed, exact, no loosening; ADR-031). `parsePaging` bridged (scaffold, `--messages`):
diff 447/447, held-out pass, fuzz 5225/5225, size 119 lines (4.8x, limit 3x+50 = 125; the first port had 172 and
failed `size`, so its number parser was folded onto Rust's `f64` parser). Coverage 70%: the unrun lines 23-30 are
`paginated` (generic over `T`, stays in TS). App side `rust/app/src/units/api_response.rs`: `parse_paging(Option<&Value>,
Option<&Value>) -> Paging` takes query values and replaces client objects with `{}` first, so `?page[$bigint]=5` is not
read as a bridge marker; `paginated(&[T], Paging, total)` matches 189 `JSON.stringify` outputs of the original byte for
byte (`rust/app/tests/api-response/paginated.{mjs,json}`; 441 since the review below). Known edge: a `0x`/`0o`/`0b` page over 2^128 may round
differently in the last bit. Not used by a route yet (wave 7 list routes). 93 app tests pass, build and clippy clean,
replay 344/344 (fallback 100%). Fresh-agent review 2026-12-23: 190,000
fuzzed `parsePaging` inputs equal; one bug in `paginated`, reachable over HTTP: pages from 2^53 printed as `1e+16` or
`9007199254740992.0` where JS prints `10000000000000000`. Fixed (`whole_number`), golden extended and now tied to the source's
hash. The app reads a typed `port::paging` (no JSON fallback values left). Gate re-run, passed (121 lines, limit 125), fuzz
3593/3593. For wave 7: `skip = (page - 1) * pageSize` past `i64::MAX` is a 500 in the original, so check the range (`as i64`
saturates to an empty 200); Express 5's default query parser does not nest (`page[a]` is a plain key); an `f64` field in a list
item prints `1.0` where JS prints `1`. Gate command:
`RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc rust-anything gate rust/api-response-rs`. Claim released.

claimed by side session of "Continue Rust port" 2026-12-23 — Wave 1
`apps/api/src/common/sqlite-compat.ts` (66 lines, 6 pure exports: `isSqliteDatabaseUrl`, `decodeNumberArray`,
`encodeNumberArray`, `decodeJsonValue`, `encodeJsonValue`, `containsInsensitive`; used by 7 services).
Paths: `rust/sqlite-compat-rs/`, `rust/app/src/units/sqlite_compat.rs`, one `pub mod` line.
State: DONE 2026-12-23 (gate passed, exact; `size` 8.9x allowed by ADR-030, user's choice). User chose a
scaffold bridge. 5 exports bridged; `decodeJsonValue` stays in TS (generic over `T`; the first service needing
it ports it). `isSqliteDatabaseUrl(url)` and `containsInsensitive(value)` take `Value` so non-strings and
lone surrogates cross exactly. Port = UTF-16 `JSON.parse` validator (iterative, lone surrogates in strings,
`1e400` -> Infinity, `-0`) + `JSON.stringify` of bridge markers (undefined, NaN/-0, BigInt throws, Date/Buffer
`toJSON`, Uint8Array index keys, RegExp/Map/Set `{}`). Recorded 1092 cases with `--messages` (267 edge inputs:
`inputs/gen-edge.mjs` -> `inputs/edge.jsonl`); diff 1092/1092 exact; held-out pass; coverage 83% (only lines
41-50 = `decodeJsonValue` unrun). No tsx needed. Compiled into `rust/app` as `units::sqlite_compat::port`
(uses the crate-root `js` from `main.rs`); not used by a route yet (wave 7 services). 80 app tests pass, build
and clippy clean, replay 344/344 (fallback 100%). Gate command:
`RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc rust-anything gate rust/sqlite-compat-rs`. Claim released.

claimed by side session "trust-proxy" 2026-12-22 — Wave 1
`apps/api/src/common/trust-proxy.ts` (security parity gate #4; exports `parseTrustProxy`,
`MAX_TRUST_PROXY_HOPS`; spec `trust-proxy.spec.ts`). Paths: `rust/trust-proxy-rs/`, maybe
`rust/app/src/units/trust_proxy.rs` + one `pub mod` line in `rust/app/src/units/mod.rs`. End state:
scaffold bridge (like ipc-security, local-proxy, http-exception-filter).
State 2026-12-22: DONE (gate passed, exact, no loosening). `rust/trust-proxy-rs` (napi, scaffold):
`parse_trust_proxy(Value) -> Result<Value, String>` (`regex` crate, `std`+`perf` only). diff 707/707 exact
with `--messages`: 450 edge inputs (`inputs/gen-edge.mjs` -> `inputs/edge.jsonl`), 46 vitest calls
(`--from-tests -- node <abs>/apps/api/node_modules/vitest/vitest.mjs run --root <abs>/apps/api
src/common/trust-proxy.spec.ts`; `npx` is not found by record on Windows), the rest generated; 100% line
coverage; held-out pass; size 155 lines (4.4x, at the 3x+50 limit). No tsx needed (no decorators, no
relative imports). Facts the port keeps: `isIP` is Node v26's `lib/internal/net.js` regex pair (zone id
`%[0-9a-zA-Z-.:]+`); JS `trim` set (U+FEFF yes, U+0085/U+180E/U+0000 no); ASCII-only `\d`; leading zeros
(`0100` -> 100, `000` -> false, `10.0.0.0/08` kept as given); 400-digit counts throw; `undefined`/`null` ->
false, other non-strings `TypeError: value?.trim is not a function`; a lone surrogate gives the plain error
with `\udxxx` as `JSON.stringify` prints it. Fresh review: fixed a wrong IPv6 quantifier (`{0,4-n}` for
`{0,5-n}`: `1:2:3:4::5:1.2.3.4` was refused) and lone-surrogate inputs (were TypeError); cases added for
both. Left as risks (bridge codec only, unreachable from `process.env`): `new String(' 1 ')` and
`{ trim: () => '1' }` give 1 in Node and TypeError in the port; a Symbol or function argument gives napi's
conversion error. Express mapping (probe `rust/trust-proxy-rs/probes/express-trust-proxy.cjs`, Express
5.2.1 / proxy-addr 2.0.8): 14 recorded accepted values make `app.set('trust proxy', v)` throw
`invalid IP address` at startup (`::` right before an IPv4 tail, e.g. `::1.2.3.4`, `1:2:3:4:5::1.2.3.4`;
zone ids with `-`/`.`/`:`), so the original API crashes at boot on them; the wiring must refuse them too.
`::1` does not trust an IPv4 `127.0.0.1` socket. Desktop runs the API with `TRUST_PROXY=1`
(`apps/desktop/src/services.ts:77`) for its loopback proxy; the exe has no proxy hop, so wave 2/11 decides
the hop meaning. Not compiled into `rust/app` yet: no consumer before wave 2 (`env.validation.ts`,
`main.ts`), it needs a new `regex` dep there, and the reminders session was editing
`rust/app/Cargo.toml` and `units/mod.rs` at the time. Claim released.

claimed by side session of "Continue Rust port" 2026-12-22 — Wave 0
`workers/analytics/src/index.ts` (94 lines; 0 exports: `snapshot` upserts a DAY
`analytics_snapshots` row per user once at start and every 24 h). Paths: `rust/app/src/units/analytics.rs`,
`rust/app/tests/analytics/`, one `pub mod` line in `rust/app/src/units/mod.rs`. End state per ADR-013: tokio task
on `Db` (ADR-023). Its `zonedDayRange` is `time.ts`'s (same code), reused from gated `rust/time-rs`.
State: done 2026-12-22 (ADR-029). `snapshot(db, now)` + `spawn(db)` (start, then every 24 h; failures
logged, retried). `time-rs` port compiled in by `#[path]`; `rust/app/src/main.rs` now declares the shared
`js` helpers at the crate root (all generated `js.rs` identical). SQL as Prisma 5.22 on SQLite (INTEGER
epoch-ms dates, upsert updates the 4 counts only, cuid-shaped id, real-clock `computedAt`). Found:
Prisma stores fractional `Float`s rounded to 16 significant digits (1/7 → `0.1428571428571428`, ~2200
values measured); `completionRate` rounded the same way. Proof: `tests/analytics/trace.mjs` runs the real
worker file unchanged (preload `worker-preload.cjs`: frozen `Date`, bundled SQLite Prisma client) on fixture
copies, 60 seeded scenarios / 89 runs / 393 rows (TEXT dates, invalid zone abort, re-runs, boundary
instants) into `trace.json` (275 KB); the Rust test replays all exactly; 5 boundary mutations (`<`/`<=`,
`>=`/`>`) all fail it. Dep added: `jiff` 1.1.1. Not started by main yet (needs `Db` opened there). Today's
desktop app does not run this worker; ADR-013 adds it. 62 app tests pass, build and clippy clean (MSVC),
replay 344/344 (fallback 100%). Claim released.

claimed by side session "notifications worker" 2026-12-22 — Wave 0
`workers/notifications/src/index.ts` (26 lines; `cleanupExpired` deletes notifications with `expiresAt < now`
every 60 s and once at start; logs; never crashes; SIGTERM disconnects). Paths:
`rust/app/src/units/notifications.rs`, one `pub mod` line in `rust/app/src/units/mod.rs`. End state: async
cleanup + spawnable tokio task on `Db` (ADR-013, ADR-023); no napi surface (DB side effects on a timer), proven by
Rust tests on fixture copies and compared with Prisma on the same fixture.
State 2026-12-22: DONE (no gate: no napi surface; proof = Rust tests against a Prisma golden). `notifications.rs`:
`delete_expired(&Db, now_ms) -> u64` runs Prisma's exact SQL ``DELETE FROM `main`.`notifications` WHERE
`main`.`notifications`.`expiresAt` < ?`` with `now` bound as integer epoch ms (Prisma stores DateTime in SQLite as
integer ms); `cleanup_expired(&Db)` logs `[notifications-worker] Removed N expired notifications` (stdout, N > 0) or
`[notifications-worker] Cleanup failed <sqlx error>` (stderr) and never fails; `spawn(Db, shutdown)` logs
`[notifications-worker] Starting`, cleans up once, then every 60 s (first tick 60 s after the first cleanup) until
`shutdown` resolves. Golden `rust/app/tests/notifications/prisma-delete.{mjs,json}` (like the throttler trace):
the real SQLite Prisma 5.22 client of `apps/desktop/resources-stage/api` deletes on a seeded fixture copy, 25 rows
of every storage shape: integer/real below the cutoff go; equal, later, NULL, TEXT (ISO or SQLite text) and BLOB
stay (numbers sort before text); numeric-looking text is stored as a number (NUMERIC affinity). Rust replays the
rows: same 10 ids, same count. Tests 6/6, clippy clean, MSVC. Fresh review: no bugs; fixed `println!` panicking
on a closed pipe (now `writeln!`, result ignored), documented Prisma's misleading text param log. Differences
(documented in the module): cleanups run one after another (`setInterval` overlaps if one takes > 60 s); failure
text is SQLx's, not Prisma's; on shutdown the task stops but leaves the shared `Db` for the app to close. Fact:
the desktop today spawns only the reminders worker (`apps/desktop/src/runtime-layout.ts`), so expired
notifications are never cleaned on desktop now; the exe will start this task (wave 11 entry). Claim released.

claimed by session "tags/dto shim + record" 2026-12-22 — Wave 0
`workers/reminders/src/index.ts` (305 lines; analyze: `isAllowedPushEndpoint` bridgeable; `processDueReminders`
takes a Prisma client and callbacks, `sendPushToUser` reads `process.env`: neither crosses napi). Planned paths:
`rust/reminders-rs/`, `rust/app/src/units/reminders.rs`, a shim under `workers/reminders/src/` if chosen.
User chose 2026-12-22: `isAllowedPushEndpoint` scaffold bridge (port compiled into rust/app, like local-proxy);
`processDueReminders` + `sendPushToUser` by shim + record (shim runs the real functions on in-memory fakes of
Prisma, mailer, web-push and env; plain-data input, call log out), then a tokio task on `Db` in rust/app; the
reminder email text (subject/text/html, `toLocaleString` in the user's zone, unescaped title kept) is recorded too.
Open question for the user: may `class MailService` in `workers/reminders/src/index.ts` get `export` (only way a
shim reaches it; else email text is tested by hand). Design notes in handoff-0006. Handed to a new session.
DONE 2026-12-22 (gate passed; side session "reminders worker port", handoff-0009). User said yes to `export` on
`MailService` (the only change to `index.ts`). Shim `workers/reminders/src/index.bridge.ts`: exports
`isAllowedPushEndpoint`, `processDueRemindersOnce`, `sendPushToUserOnce`, `sendReminderEmailOnce` (one JSON scenario
in; result/error, call log, per-reminder log via AsyncLocalStorage, final state out; strict validation, else
`TypeError: invalid scenario`). Fakes: Prisma with SQLite semantics (epoch ms, `@updatedAt` as `"now()"`,
all-or-none `$transaction`, lazy PrismaPromise, rowid ties); `web-push`/`nodemailer` redirected by
`module.registerHooks` (fake `setVapidDetails` only logs); faults `claimLost`, `vanish` (row deleted before the
delivery transaction), `mail`, `transaction`, `push`. Crate `rust/reminders-rs/` (scaffold), port generic over
`Effects`; in-memory `Mem` serves the bridge. Inputs `inputs/make-edge.mjs` -> `inputs/edge.jsonl` (479).
Record: `rust-anything record . --count 250 --inputs inputs/edge.jsonl --messages --resolve-from ../../workers/reminders
"--node-arg=--env-file=<abs>/rust/reminders-rs/tsx.env" "--node-arg=--import=file:///<abs>/node_modules/tsx/dist/loader.mjs"`
(gate needs the same two `--node-arg`s). diff 2064/2064 exact; gate: size 1.6x, 2 `recorded-literal` (V8 RangeError
text, `Infinity`), held-out 202 fresh + 150 perturbed; outputs identical under TZ=UTC, America/St_Johns,
America/Santiago. App: `rust/app/src/units/reminders.rs` compiles js/utf16/port via `#[path]`; `Live` = SQLx on
`Db` (Prisma SQL semantics, `BEGIN IMMEDIATE`, cuid, P2025 text, missing user -> Prisma's inconsistent-result
error), web-push 4.0.0 `setVapidDetails` checks, `WorkerEnv::desktop()` (blanks SMTP_HOST/USER/PASSWORD and
VAPID keys like `services.ts` `workerEnv()`, so email is always skipped and push sends nothing: SMTP/push transports
are not wired); `spawn(Db, WorkerEnv)` = bootstrap (first poll awaited, failure ends the task; then 30 s ticks,
`MissedTickBehavior::Delay`, polls overlap in a `JoinSet` aborted with the handle). `futures = "0.3"` added to
`rust/app/Cargo.toml`. Tests 15/15 (one compares SQL end state with the gated `Mem` run on the same scenario);
full `cargo test` 77/77; clippy clean. Fresh review: fixed in-flight polls surviving abort, tick bursts, silent
skip of a userless row; recorded the rejecting poll (`vanish`); documented SQLx error text in `lastError`.
Risks: same-user BROWSER reminders with subscription pruning are order-dependent under `Promise.all` (not
recorded); jiff tzdb vs ICU drift and Node ICU >= 72 printing U+202F before AM/PM (only if SMTP is ever enabled);
the dev tsx web-push `.default` bug (dev only). Wave 11 must start it with `WorkerEnv::desktop()` after migrations
and API health, and respawn it after restartApi/backup/restore (`services.ts:223-237`). `mod.rs` is generated by
`app wire`: keep `pub mod reminders;`. Claim released.

claimed by session "Workflow start skills review" 2026-12-22 — Wave 0
`apps/api/src/tags/dto/create-tag.dto.ts` (`CreateTagDto`: class-validator decorators, no functions; the
behavior is Nest's ValidationPipe from `app.setup.ts` + `common/validation.ts`); paths:
`rust/create-tag-dto-rs/`, `rust/app/src/units/`, shim `apps/api/src/tags/dto/create-tag.dto.bridge.ts`.
User chose 2026-12-22: shim + record (like ADR-022). Handed to a new session "tags/dto shim + record".
State 2026-12-22: DONE (gate passed). Shim `validateCreateTagBody(body)` (async; rust-anything records
async exports) runs the real `ValidationPipe` (same options, `@Body()` metadata) and the real
`HttpExceptionFilter.catch` with a capturing response, so a case holds the DTO or the exact status + body.
Bridge scaffold; record with `--messages --resolve-from ../../apps/api --node-arg=--env-file=<abs>/tsx.env
--node-arg=--import=tsx` (record runs node in a temp folder; `tsx.env` points tsx at `apps/api/tsconfig.json`,
else TC39 decorators break class-validator; fuzz needs `--import=file:///.../node_modules/tsx/dist/loader.mjs`).
diff 208/208 exact (192 inputs in `inputs/edge.jsonl` + 16 generated), size 3.2x, held-out had nothing new;
fuzz with `inputs/gen-bodies.mjs` 55,831/55,831. Facts the port keeps: whitelist errors first in V8
`Object.keys` order (array indexes ascending), then `name` (maxLength, minLength, isString), then `color`
(skipped for null/undefined); `__proto__`/`prototype`/`constructor` stripped in place, recursively, and the 10
`Object.prototype` method names dropped silently (class-transformer skips them); arrays report their indexes;
validator 13.15.35 `isLength` subtracts surrogate pairs and each U+FE0E/U+FE0F after a non-selector unit (a lone
U+FE0F counts 1); a BigInt body is a 500. Axum: `rust/app/src/units/create_tag_dto.rs` `validate(Option<&Value>)`
-> `CreateTagDto { name, color: Option<String> }` or `HttpError` 400 via the filter port; tests 12/12; one
`pub mod` line in `units/mod.rs`. Fresh review: fixed an O(n^2) whitelist dedupe (240k-item array 24 s -> 0.4 s)
and recursive strip (a 3000-deep body crashed node; now a loop), NaN `Map` key; added cases. Left as risks: from
~2000 nesting levels Node's recursion overflows and sends a 500, the port answers 400 (V8-stack-dependent; the
bridge's JS codec throws first, so no case); bridge-only `Map` keys that are objects/arrays/dates/bigints or lone
surrogates are not reported as Node does. For the body-parser unit (`app.setup.ts`, wave 2): strict JSON refuses
top-level primitives (400 `Malformed request body`); Node takes `1e400`, a BOM, invalid UTF-8, lone surrogate
escapes, utf-16le and any depth where serde refuses; urlencoded needs qs rules. Wire in wave 7 (`tags`).

claimed by session "Workflow start skills review" 2026-12-22 — Wave 0
`apps/desktop/src/local-proxy.ts` (2 exports; analyze: `isForeignApiOrigin` bridgeable, `startLocalProxy`
is an async HTTP server); paths: `rust/local-proxy-rs/`, `rust/app/src/units/local_proxy.rs`.
End state: scaffold bridge for `isForeignApiOrigin`; `startLocalProxy` becomes the Axum middleware
`local_proxy::guard` (user 2026-12-22: embedded server, no forwarding). State 2026-12-22: DONE
(gate passed): 231/231 exact, held-out pass, 1.0x; layer tests 8/8 (vitest cases, Node URL
normalization, raw Host bytes). Fresh review: fixed raw Host bytes and bad
header values (500, Node throws). User chose to fix the two security gaps now (ADR-026, stricter
than Node): raw-path `/api` is guarded too, and non-`/api` requests lose `x-myday-local-token` and
`x-forwarded-*`. Wiring (wave 11): serve with `into_make_service_with_connect_info::<SocketAddr>()`
and bind 127.0.0.1, or `x-forwarded-for` is `""` or IPv6 text. Parity gaps: hyper 400s targets Node takes (`\`, `^`, `|`, `{`, 8-bit bytes);
a target `new URL` rejects is a 400 where Node throws.

claimed by session "Workflow start skills review" 2026-12-22 — Wave 0
`apps/desktop/src/data-dir.ts` (7 exports; analyze: 2 bridgeable, the rest read env/os or write
files); paths: `rust/data-dir-rs/`, `rust/node-path/`. End state: scaffold (user 2026-12-22). Bridged `dataPaths` only;
`ensureDataDir` moved to js_only (writes folders under generated roots; no sandbox on Windows).
The other 5 exports are ported and proven by temp-folder tests (user's choice). State 2026-12-22:
DONE (gate passed). diff 250/250 exact, held-out pass. Shared crate `rust/node-path/` (Node v26.15.1
`path.win32`, own tests). `size` 8.0x on ADR-025 (user allowed 8x; gate counts path dependencies).
Fresh review: node-path resolve/dirname/isAbsolute 0 diffs on 150k random inputs vs Node; fixed
pointer JSON (no depth limit via serde_stacker, 1e999, lone surrogates in other keys, last key
wins) and EISDIR/ENOTDIR messages, with tests. Left as risks: homedir()/cwd failure gives "" where
Node throws; paths over 260 chars succeed in Rust; a lone surrogate in `dataDir` or a key is
rejected; fs errors beyond the mapped codes say UNKNOWN. Not wired (desktop unit, ADR-019).

claimed by session "Workflow start skills review" 2026-12-22 — Wave 0
`packages/types/src/{common,enums}.ts` (types and `as const` arrays only: 0 bridgeable exports);
paths: `rust/app/src/units/types/`, `rust/app/src/units/mod.rs` (one `pub mod` line),
`rust/app/Cargo.toml` (serde `derive`). End state: serde wire types in `rust/app`, proven by unit
tests against the TS source.
State 2026-12-22: DONE. `cargo test types::` 5/5 (MSVC); one test reads `enums.ts` and compares all
21 arrays. Fresh review: `REMINDER_STATUS` lacked `PROCESSING` (Prisma enum and
`apps/api/src/common/enums.ts` have it); user said fix both: added to `enums.ts` and Rust
`ReminderStatus` (tsc on types, api-client, api: 0 errors). Open for wave 2: `app.setup.ts:62` 401 body
`{"success":false,"message":...}` has no `error`, so it is not `ApiErrorBody`; user chose its own type
when app.setup is ported. `PaginationParams` is u64: parse query strings with serde_urlencoded.

claimed by session "Workflow start skills review" 2026-12-21 23:00 — Wave 0
`packages/types/src/time.ts` (all recorded cases of its 4 exports); paths: `rust/time-rs/`,
`rust/research/timezones.md`.
State 2026-12-22: DONE (gate passed, weaker: 4 accepted known diffs). diff 2867/2871 exact + 4 known
diffs, error text compared (`--messages`). Known diffs (user yes 2026-12-22): 4 Cuba/America/Havana cases
in Nov 2026-Mar 2027, port's tzdata 2026f is current, original's ICU 2026e is stale.
Gate notes: `size` 19.8x on ADR-024 (user allowed 20x); 2 `// recorded-literal:` (ICU IST ->
Asia/Kolkata, MIT -> Pacific/Apia: no other tzdata name); other ICU aliases point at unrecorded
tzdata names with identical offsets (user chose this). Fresh review: 3 `now` ToNumber bugs fixed
(null, -0, BigInt in array), cases added. Left as risks: lone surrogates throw at the napi String boundary; recorded only
under TZ=UTC (manual check under 9 machine zones: 0 mismatches). Not wired (types package; wired
with its callers).

claimed by session "Workflow start skills review" 2026-12-21 22:10 — Wave 0
`apps/desktop/src/ipc-security.ts` (all recorded cases of its 3 exports); paths:
`rust/ipc-security*/`, `rust/app/src/units/ipc_security.rs`. Then `packages/types/src/time.ts`.
State: bridged (`rust/ipc-security-rs`, napi, end-state scaffold), recorded 1360 cases
(generated + `inputs/urls.jsonl` URL edge cases + desktop vitest calls; 100% line coverage),
`src/port.rs` written (`url` crate). **Blocked at build**: napi-rs on `x86_64-pc-windows-gnu`
needs MSYS2's libnode.dll; this machine has no MSVC linker (no VS Build Tools) and no
`wasm-bindgen`. Needs a toolchain decision from the user (MSVC Build Tools or wasm bridge).
Update 2026-12-21: MSVC Build Tools installed (ADR-019). Gate passed 1360/1360. Fresh-agent
review added 116 inputs (`inputs/review.jsonl`; all inputs now `inputs/all.jsonl`): re-record =
1458 cases, diff 1454/1458. Only difference: host `xn--` — Node (ada) accepts `http://xn--/`
(origin `http://xn--`), `url` 2.5.9 / `idna` 1.1.0 (latest) reject it, so the port returns false
where Node returns true when `origin` is literally `http://xn--`. Unreachable in the app (origin
is always `http://127.0.0.1:<port>` or `''`); Rust side fails closed. User accepted it
2026-12-21: 2 entries in `ipc-security-rs/known-diffs.jsonl`. **Gate passed** (weaker pass: 
`--accept-known-diffs 2`): 1454/1458 exact + 4 accepted, 100% coverage, 250 held-out inputs.
**Unit done** (proof = unit gate). Not wired: desktop unit, no HTTP route (ADR-019). Next unit:
`packages/types/src/time.ts`. Gate command: `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc
rust-anything gate rust/ipc-security-rs --accept-known-diffs 2`.

2026-12-20 claim on `common/decorators` lapsed (>2h); taken over 2026-12-21 by session of
2026-12-21. Its glue `rust/app/src/units/decorators.rs` did not compile (E0119) and invented a
default user; rewritten to return `Option` like the original. Not bridged, not wired, no gate.
Claimed again 2026-12-21 by side session of "Continue Rust port" (checkpoint 1 re-verified:
front-door replay 344/344, fallback 100%). User chose an Axum extractor (ADR-020): `CurrentUser`
`FromRequestParts` added, unit test passes, `cargo build` clean, replay still 344/344. No bridge or
gate by decision; not wired until the auth unit (wave 6) attaches the user. Claim released.

claimed by side session of "Continue Rust port" 2026-12-21 — Wave 0
`apps/api/src/common/filters/http-exception.filter.ts` (exports `clientStatusForUnknownException`,
`buildErrorBody`; `HttpExceptionFilter`); paths: `rust/http-exception-filter*/`,
`rust/app/src/units/http_exception_filter.rs`. User chose bridge + Axum layer (ADR-021).
State 2026-12-21: bridged (`rust/http-exception-filter-rs`, napi, `HttpExceptionFilter` kept in
TS), recorded 277 cases (generated + `inputs/edge.jsonl`), `src/port.rs` written, **gate passed**
(277/277, held-out 50/50, MSVC). Record and gate need tsx for the decorator in the source:
`record --resolve-from ../../apps/api --node-arg=--import=tsx`; `gate --node-arg=--import=file:///C:/Users/ASUS/Downloads/my_day_main/My_day/node_modules/tsx/dist/esm/index.mjs`.
App side: `HttpError` (`IntoResponse`) compiles the gated `port.rs` in via `#[path]` (no napi in
the exe), sends `application/json; charset=utf-8` and Express's weak ETag (sha1/base64 added
to `rust/app`); 6 unit tests pass; replay 344/344, fallback 100% (no route served by Rust yet).
Known edge: an unknown error with a fractional 4xx `status` (e.g. 450.5) — Node's
`res.status(450.5)` throws; Rust answers 500. Unreachable from body-parser. Claim released.

claimed by side session of "Continue Rust port" 2026-12-21 — Wave 0
`apps/api/src/common/metrics/` (`MetricsService`, `MetricsInterceptor`); paths:
`rust/metrics-rs/`, `rust/app/src/units/metrics.rs`. User chose bridge class + Axum layer
(ADR-022). State 2026-12-22: rust-anything refuses a class with an accessor
(`emailFailuresTotal`), and a shim only inside a unit, so (user's choice) a NEW file
`apps/api/src/common/metrics/metrics-store.bridge.ts` (`MetricsStore`, methods only, delegates
to `MetricsService`; not imported by the app; delete at cut-over) is bridged
(`--end-state scaffold`). Its `render(reminders, uptimeSeconds)` pins `process.uptime()` to the
argument, so recordings do not depend on the recorder's uptime. Recorded 2723 class cases
(`explore.json`), `src/port.rs` written (ICU root collation via `icu_collator` for
`localeCompare`, `indexmap` for Map order), diff exact 2723/2723, **gate passed** (held-out 46/46,
MSVC). Gate flag needs tsx's full loader (CJS `.ts` resolution for the shim's relative import):
`--node-arg=--import=file:///C:/Users/ASUS/Downloads/my_day_main/My_day/node_modules/tsx/dist/loader.mjs`
(the `dist/esm/index.mjs` flag above only works for single-file units). App side:
`Metrics` (Arc<Mutex> state, real uptime from startup), `track` route middleware + `layer()`
(mirrors the interceptor: Express-style route pattern from `MatchedPath`, skips unmatched
routes and responses marked `GuardRejected`, records `ErrorResponse`-marked errors with the
route's success status 201/200 as Nest does); `HttpError` responses now carry `ErrorResponse`.
Not wired yet: `route_layer` panics on a router without routes; add `layer()` with the first
Rust route. Deps added to `rust/app`: `icu_collator`, `indexmap`, `serde`, serde_json
`unbounded_depth`, dev `tower`. 13 app tests pass, clippy clean, `tsc --noEmit` on apps/api 0
errors, replay 344/344 (fallback 100%). No recorded HTTP case hits `GET /api/health/metrics`
(needs METRICS_TOKEN). Claim released.

claimed by side session of "Continue Rust port" 2026-12-22 — Wave 0
`apps/api/src/common/throttler/` (rate-limit storage); paths: `rust/app/src/units/throttler.rs`,
`rust/app/tests/throttler/`. State: done 2026-12-22 (ADR-027). Desktop never runs
`DatabaseThrottlerStorage`: `app.module.ts` (and the bundled API) use `@nestjs/throttler`
`ThrottlerStorageService` when `prisma.isSqlite`. User chose to port that in-memory store:
`ThrottlerStore` (6.7.1 semantics, clock passed in) + `Throttler` (shared handle, 60 s idle sweep
from the first hit). `DatabaseThrottlerStorage` is not ported; delete at cut-over. Proof:
`tests/throttler/trace.mjs` records 6000 seeded calls on the real class with a fake `Date.now`
into `trace.json` (984 KB); the Rust test replays all exactly (a flipped `>=` fails it). Not used
by a route yet (the `common/guards` throttler guard will). 44 app tests pass, build and clippy
clean, replay 344/344 (fallback 100%). Claim released.

claimed by side session of "Continue Rust port" 2026-12-22 — Wave 0
`apps/api/src/prisma/` (`PrismaService`, `PrismaModule`); paths: `rust/app/src/units/prisma.rs`.
End state per ADR-012 (SQLx SQLite): a `Db` pool with the same `file:` URL handling and PRAGMAs.
State: done 2026-12-22 (ADR-023). `Db::open(url)` / `Db::from_env()` (`DATABASE_URL`): strips
`file:`, drops `?…`, no percent-decoding (as Prisma 5.22); create_if_missing, foreign_keys on,
busy_timeout 5000 ms, WAL, synchronous NORMAL on every connection (user's choice; HTTP cannot see
it), 2 × CPUs + 1 connections. Not bridged: no napi surface, Prisma behaviour measured on fixture
copies with the bundled desktop API. Dep added: `sqlx` 0.9 (runtime-tokio, sqlite; bundled
libsqlite3), dev `tempfile`. Not used by a route yet. 3 prisma tests (fixture copy under a path
with a space), 40 app tests pass, build and clippy clean, replay 344/344 (fallback 100%).
Note: the MinGW `lib/gcc/x86_64-w64-mingw32/16.1.0/libgcc.a` had vanished (dir changed
2026-12-22 02:09); restored by copying the install's own `x86_64-w64-mingw32/16.1.0/libgcc.a`.
Claim released.

Toolchain 2026-12-22 (ADR-028): `rust/app/rust-toolchain.toml` pins
`stable-x86_64-pc-windows-msvc`; no MinGW needed for `rust/app` any more. On MSVC: 44 app tests
pass, build and clippy clean, exe links `VCRUNTIME140.dll`, replay 344/344 (fallback 100%).

Blocker before any unit moves (checkpoint 1):
- 2026-12-21 21:45: re-recorded with custom normalizers `now`, `token`, `expires` (saved in
  `app-cases/rust-anything.json`). The recording now has 344 cases (49 hand-written + traps).
  `now` deliberately skips `…:00.000Z` so fixture dates stay literal. The `createdAt` failures
  (023, 034, 035) are gone.
- 2026-12-21 front-door replay: 281/344, fallback 100%. All 63 failures are one difference,
  `header x-ratelimit-reset` (recorded 58/59/60, replay 59/60), all in `trap-*` cases. It is
  seconds left in the 60s throttle window (timing noise, not behavior). rust-anything 6.3.0
  applies normalizers to header values without the header name, and lists only `etag` and
  `last-modified` as presence-only. Proposed fix: re-record with
  `--normalize ratelimit_reset='^(?:5\d|60)$'`. Recorded `x-ratelimit-remaining` values are 2–9 and
  95–99 and never 50–60, so remaining/limit stay compared. Waiting for the user's approval.
- 2026-12-21 (user approved normalizing): applied instead as a case edit, not a normalizer —
  every `x-ratelimit-reset` / `x-ratelimit-reset-account` value in `app-cases/http/*.toml` is
  now `"[..]"` (header still required, value free; `x-ratelimit-remaining` stays exact).
  **A re-record overwrites this**: after any `app record`, run
  `sed -i -E 's/^(x-ratelimit-reset(-account)?) = "[0-9]+"$/\1 = "[..]"/' rust/app-cases/http/*.toml`.
- Result: original 344/344 (2 runs), front door 344/344 (3 runs), fallback 100%.
  **Checkpoint 1 met.** Next: Wave 0 units.
- `013-login-validation` "no response" flake (seen once in 3 runs on 2026-12-19) did not recur
  in 5 later full runs.

## Checkpoints

Stop for the user's go-ahead after each wave, first after `app record` + front-door replay is
100%. Report units done, gate results, replay results, fallback rate, and
`obligations --check` blockers at every checkpoint.