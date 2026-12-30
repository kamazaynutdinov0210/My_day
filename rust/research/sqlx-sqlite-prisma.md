# SQLx + SQLite against the existing Prisma database

Verified 2026-12-19 against `sqlx 0.9.1` (latest on crates.io, MSRV 1.94.0; local rustc/cargo 1.100.1)
and the desktop database produced by Prisma 5.22.0 from `prisma/desktop/schema.prisma`
(`provider = "sqlite"`) and `prisma/desktop/migrations/20261213000000_init/migration.sql`.

## Repo schema inventory (what SQLx will actually read)

- 33 tables, 51 indexes, all ids `TEXT` (Prisma `cuid()`), FKs `ON DELETE CASCADE ON UPDATE CASCADE`.
- 85 `DateTime` fields -> DDL `DATETIME`; 30 `@default(now())` -> `DEFAULT CURRENT_TIMESTAMP`;
  `updatedAt DATETIME NOT NULL` has **no** DB default (Prisma `@updatedAt` supplies it).
- 6 `BOOLEAN` columns (`emailVerified`, `cancelled`, 3x `read`, `enabled`); 1 `REAL`
  (`analytics_snapshots.completionRate`); everything else `TEXT`/`INTEGER`.
- No `Json`, `BigInt`, `Decimal`, `Bytes`, or Prisma `enum` in this schema. Enum-like columns are
  `TEXT` with defaults (`'TODO'`, `'MEDIUM'`, `'COMPLETED'`, `'NONE'`, ...). JSON is plain `TEXT`:
  `habits.scheduleDays NOT NULL` (number array), `daily_briefings.stats NOT NULL` (object),
  `activity_logs.metadata NULL`.
- Desktop URLs are `file:<path>` (`apps/desktop/src/runtime.ts` `sqliteDatabaseUrl`);
  `apps/api/src/prisma/prisma.service.ts:29-38` already sets `journal_mode=WAL`,
  `synchronous=NORMAL`, `busy_timeout=5000` on SQLite. Match those PRAGMAs.

## 1. Connecting to the existing file

```rust
use std::time::Duration;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};

let opts = SqliteConnectOptions::new()
    .filename(db_path)                        // OS path; strip Prisma's "file:" prefix first
    .create_if_missing(false)                 // default: never silently create an empty DB
    .journal_mode(SqliteJournalMode::Wal)     // optional once the file is WAL (persistent in file)
    .synchronous(SqliteSynchronous::Normal)   // matches prisma.service.ts
    .busy_timeout(Duration::from_secs(5))     // SQLx default is 5s
    .foreign_keys(true);                      // SQLx default ON; SQLite's own default is OFF
let pool = SqlitePoolOptions::new().max_connections(8).connect_with(opts).await?;
```

- Defaults (`SqliteConnectOptions`): `create_if_missing = false`, `foreign_keys = ON` (SQLx issues
  `PRAGMA foreign_keys = ON` per connection), `busy_timeout = 5s`, `synchronous` unset (SQLite
  default `FULL`), `journal_mode` unset (SQLite default `DELETE` on a new file). Use
  `.pragma("k", "v")` for anything else; `SqliteConnectOptions::from_str("sqlite:///...")` parses a
  URL (`file:` URLs must be converted to paths or a `sqlite:` URL).
- WAL is recorded in the DB header and inherited by later connections; opening a WAL database with
  a *different* `journal_mode` resets it. Changing `journal_mode` takes a lock SQLx notes cannot
  be waited on via `busy_timeout`, so set it best-effort at open, not as a hard startup failure.
- **Never run migrations.** `sqlx::migrate!` / `Migrator::run` creates and writes
  `_sqlx_migrations`; merely connecting or creating a pool does not. Never call them, leave
  `_prisma_migrations` untouched (read-only `SELECT` is fine for a schema-version check), and omit
  the `migrate` feature.

## 2. Prisma -> SQLx type traps

Prisma 5.22 native SQLite conversion (`prisma-engines` `quaint/.../sqlite/native/conversion.rs`)
is the source of truth for what is on disk:

| Prisma / DDL | Stored by Prisma | SQLx 0.9 Rust type | Trap |
| --- | --- | --- | --- |
| `String` / `TEXT` | UTF-8 text | `String`, `&str` | none |
| `String?` / `TEXT` | NULL or text | `Option<String>` | use `try_get::<Option<T>,_>` |
| `Boolean` / `BOOLEAN` | INTEGER 0/1 | `bool` (SQLx also binds 0/1) | decodes non-zero; expects integer storage |
| `Int` / `INTEGER` | 64-bit int | `i64` (or `i32`, overflow-checked) | SQLite has no int widths |
| `Float` / `REAL` | f64 | `f64` | none |
| `DateTime` / `DATETIME` | **INTEGER ms** since Unix epoch UTC | **NOT `DateTime<Utc>`** - use `i64` | see below |
| enum-like `String` / `TEXT` | text, DB defaults | `String` or own enum `TryFrom` | no DB enforcement |
| JSON-in-`TEXT` | JSON text (`serde_json::to_string`) | `String` + `serde_json`, or `sqlx::types::Json<T>` | must byte-match serialization |

Types absent from this schema (Prisma SQLite mapping only): `BigInt` -> `INTEGER` (`i64`);
`Decimal` -> `DECIMAL`, coerced through f64 by Prisma (no SQLx SQLite support; map as TEXT/string);
`Json` -> `JSONB` DDL but JSON TEXT on disk (`sqlx::types::Json<T>`, `json` feature); `Bytes` -> `BLOB`
(`Vec<u8>`).

**The DateTime trap (critical).** Prisma encodes `DateTime` with `timestamp_millis()` (INTEGER ms)
and decodes `DATETIME` INTEGER with `Utc.timestamp_millis_opt(i)`. SQLx's `chrono` support for
SQLite differs (`sqlx-sqlite/src/types/chrono.rs`): decoding INTEGER uses `timestamp_opt(value, 0)`,
i.e. **seconds** (a Prisma ms value becomes a year ~57000 with no error); REAL is read as a Julian
day; TEXT is parsed as RFC3339 / `%F %T%.f`; encoding `DateTime<Tz>` writes an RFC3339 **TEXT**
string and `NaiveDateTime` writes `%F %T%.f`. Never bind or decode `DateTime<Utc>` against this DB;
use `i64` milliseconds at the SQL boundary:

```rust
use chrono::{DateTime, Utc};
fn to_db_ms(dt: DateTime<Utc>) -> i64 { dt.timestamp_millis() }
fn from_db_ms(ms: i64) -> Result<DateTime<Utc>, sqlx::Error> {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .ok_or_else(|| sqlx::Error::Decode("invalid epoch-ms timestamp".into()))
}
```

Mixed storage classes: `DEFAULT CURRENT_TIMESTAMP` on 30 columns makes SQLite write TEXT
`YYYY-MM-DD HH:MM:SS` (UTC) whenever the default fires, while rows where Prisma supplies a JS
`Date` (e.g. `updatedAt`, explicit `createdAt`) hold INTEGER ms. Prisma's decoder accepts both
(`%Y-%m-%d %H:%M:%S` naive UTC, RFC3339, RFC2822 for TEXT), so both may coexist; SQLite sorts
INTEGER before TEXT, so `ORDER BY`/range comparisons on a mixed column are wrong. Always bind
`createdAt`/`updatedAt`/`startDate`/etc. explicitly as `i64` ms (never rely on `CURRENT_TIMESTAMP`)
and, when decoding, try `i64` first and fall back to `NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")`.
SQLx's `chrono` feature does not make `DateTime<Utc>` columns correct; it only adds the misleading impls.

## 3. Runtime queries without `DATABASE_URL`

Use the function API, not the compile-time macros: `query!`/`query_as!` expand by connecting to
`DATABASE_URL` at build time (or read a `.sqlx` offline cache from `cargo sqlx prepare`).
`sqlx::query`, `sqlx::query_as`, `Query::bind`, `Row::try_get` are purely runtime: no
`DATABASE_URL`, no `.sqlx` directory, no `macros` feature.

```rust
use sqlx::{FromRow, Row};

// Dynamic query: fixed SQL text, all values bound.
let rows = sqlx::query(
    r#"SELECT "id", "name", "scheduleDays", "createdAt" FROM "habits"
        WHERE "userId" = ? AND "archivedAt" IS NULL ORDER BY "position" LIMIT ?"#,
).bind(&user_id).bind(limit).fetch_all(&pool).await?;
let raw_days: String = rows[0].try_get("scheduleDays")?;   // JSON text
let created_ms: i64 = rows[0].try_get("createdAt")?;       // epoch ms, NOT DateTime
let days: Vec<i64> = serde_json::from_str(&raw_days)?;

#[derive(FromRow)] // camelCase DB columns -> snake_case Rust fields
struct HabitRow {
    id: String,
    name: String,
    #[sqlx(rename = "scheduleDays")] schedule_days: String,
    #[sqlx(rename = "createdAt")] created_at: i64,
}
let habits: Vec<HabitRow> = sqlx::query_as::<_, HabitRow>(
    r#"SELECT "id", "name", "scheduleDays", "createdAt" FROM "habits" WHERE "userId" = ?"#,
).bind(&user_id).fetch_all(&pool).await?;
```

- Double-quote camelCase identifiers (`"userId"`, `"createdAt"`); unquoted names fold case and will
  not match. `#[derive(FromRow)]` needs the `derive` feature (a hand-written `FromRow` impl avoids
  it); column names must match fields or use `#[sqlx(rename = "...")]`.
- `Row::try_get` returns `Error::ColumnDecode` on type/storage-class mismatch and
  `Error::ColumnNotFound` on bad names. `fetch_optional` for 0..1 rows, `fetch_one` for exactly
  one, `execute` for writes.
- For dynamic `IN` lists bind one JSON array with `WHERE "id" IN (SELECT value FROM json_each(?))`
  and `serde_json::to_string(&ids)?`; otherwise chunk binds (default host-parameter limit 32766,
  older builds 999).

## 4. SQLite gotchas

- **LIKE / `contains` is ASCII-only case-insensitive.** SQLite `LIKE` folds case only for ASCII
  characters; non-ASCII text compares case-sensitively without ICU. `=` and `IN` are
  case-sensitive. Prisma's SQLite `contains`/`startsWith`/`endsWith` translate to `LIKE`; keep
  `LIKE` (optionally with `ESCAPE '\'` for literal `%`/`_`) rather than inventing `lower()`/ICU
  semantics. `case_sensitive_like` is deprecated; do not rely on it.
- **Parameter binding.** Always `?` placeholders with `.bind(...)`; never interpolate values.
  Binding is typed (i64, f64, text, blob, null); `Option<T>` binds NULL.
- **JSON is TEXT.** No JSON column type; `json_extract`/`json_each` operate on the TEXT value.
  `sqlx::types::Json<T>` serializes compact JSON into TEXT; match Prisma's encoding (compact,
  `serde_json` key order) for the three JSON-text columns if responses are compared byte-for-byte.
- **RETURNING.** Supported since SQLite 3.35.0 (2021-03-12); `sqlx-sqlite` 0.9.1 depends on
  `libsqlite3-sys >=0.30.1, <0.41.0`, and 0.40.0 bundles SQLite 3.53.1, so
  `INSERT/UPDATE/DELETE ... RETURNING` works via `query`/`query_as` + `fetch_one` (`execute()`
  discards returned rows). Pair `RETURNING` with a guarded `WHERE` (or check `rows_affected()`).
- **Transactions.** `let mut tx = pool.begin().await?; ... tx.commit().await?;` rolls back on drop.
  Plain `BEGIN` is `DEFERRED`: a read-then-write transaction can hit `SQLITE_BUSY` when it upgrades
  after another writer committed. For read-modify-write use `pool.begin_with("BEGIN IMMEDIATE").await?`
  (matches Prisma, which begins SQLite transactions with `BEGIN IMMEDIATE`); `busy_timeout` is
  honoured while waiting for the write lock.
- **Conditional UPDATE / CAS.** Do not read-then-write outside a transaction. Shape for one-time
  tokens/sessions (`usedAt`/`revokedAt` are nullable `DATETIME`):
  `UPDATE "password_reset_tokens" SET "usedAt" = ? WHERE "id" = ? AND "usedAt" IS NULL`, then
  require `res.rows_affected() == 1`. `rows_affected()` maps to `sqlite3_changes()`, the rows
  modified by the most recent INSERT/UPDATE/DELETE on that connection (trigger/FK side effects
  excluded). Run it inside `BEGIN IMMEDIATE` when other statements follow.
- **Concurrency.** WAL allows concurrent readers with one writer; a second writer gets
  `SQLITE_BUSY` once `busy_timeout` expires. Keep write transactions short, keep the pool small
  (e.g. 4-8 connections; `max_connections` defaults to 10), never hold a transaction across
  `.await` points that do I/O (HTTP, email). `synchronous=NORMAL` under WAL matches the existing
  service. `PRAGMA foreign_keys=ON` is per connection (set via options).

## 5. Cargo features and static SQLite

```toml
[dependencies]
sqlx = { version = "0.9.1", default-features = false, features = [
  "runtime-tokio",   # tokio runtime; no TLS feature needed for SQLite
  "sqlite-bundled",  # = _sqlite + sqlx-sqlite/bundled; or "sqlite" for extra sub-features
  "json",            # only if using sqlx::types::Json / serde_json::Value directly
  "derive",          # only for #[derive(FromRow)]
] }
```

- sqlx 0.9.1 defaults are `["any", "macros", "migrate", "json"]`; `sqlite` is **not** default.
  `sqlite` = `["sqlite-bundled", "sqlite-deserialize", "sqlite-load-extension", "sqlite-unlock-notify"]`
  (0.8.x `sqlite` only bundled; `sqlite-unbundled` opts out). Omit `migrate` and `macros` on
  purpose: no `_sqlx_migrations`, no `DATABASE_URL` at build time.
- `sqlite-bundled` statically links the SQLite amalgamation from `libsqlite3-sys` (0.40.0 = SQLite
  3.53.1) compiled by `cc` at build time; no `sqlite3.dll` to ship on Windows. `sqlite-unbundled`
  dynamically links system SQLite and is unsuitable for the desktop bundle.
- `sqlx-sqlite` requires a single `libsqlite3-sys` in the tree (`links = "sqlite3"`); adding
  `rusqlite` or another SQLite crate can conflict. Its allowed range is `>=0.30.1, <0.41.0`;
  `cargo update` may move it within that range, so pin `libsqlite3-sys` if a build breaks.
- `chrono` is not listed because timestamps cross the boundary as `i64` ms; add it only if you
  want the (still wrong-for-Prisma) `DateTime` impls.

## 6. `x86_64-pc-windows-gnu` known issues

- `.cargo/config.toml` forces `target = "x86_64-pc-windows-gnu"` with `linker = "gcc"`. Bundled
  SQLite is C code: `cc` must find a MinGW-w64 `gcc` for that target (local: winlibs MinGW-w64
  16.1.0, msvcrt, posix-seh). Without it the build fails with "Failed to find tool. Is `gcc.exe`
  installed?" (rust-lang/rust#109623). Build and run `SELECT sqlite_version()` early.
- launchbadge/sqlx#822 (2020, sqlx 0.4.1, rustc crash on windows-gnu+mingw when `sqlite` was enabled)
  is old and closed, but windows-gnu is a lightly tested target: smoke-test the bundled build.
- rusqlite#375 / PR #774 (2020, `libsqlite3-sys` 0.9.1 picked a Cygwin VFS on MinGW and failed to
  link `cygwin_conv_path`/`__errno`) was fixed long ago; current 0.40.0 is not affected.
- Open rusqlite#1735: when **cross-compiling**, the bundled `libsqlite3-sys` build is reported not
  to respect `--target`. Native Windows-host -> windows-gnu is fine because `cc`/`gcc` are the
  target toolchain; if cross-compiling, set `CC_x86_64_pc_windows_gnu` explicitly.
- Keep the MinGW runtime consistent: `gcc` must be on `PATH` and match the target ABI; a CRT
  mismatch (msvcrt vs UCRT) surfaces as link errors from `sqlite3.o`.

## Sources

- SQLx options: https://docs.rs/sqlx/latest/sqlx/sqlite/struct.SqliteConnectOptions.html ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/src/options/mod.rs ; https://docs.rs/sqlx/latest/sqlx/sqlite/struct.SqliteQueryResult.html
- SQLx SQLite types: https://docs.rs/sqlx/latest/sqlx/sqlite/types/index.html ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/src/types/chrono.rs ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/src/types/bool.rs ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/src/type_info.rs
- SQLx runtime API: https://docs.rs/sqlx/latest/sqlx/fn.query.html ; https://docs.rs/sqlx/latest/sqlx/fn.query_as.html ; https://docs.rs/sqlx/latest/sqlx/trait.Row.html ; https://docs.rs/sqlx/latest/sqlx/trait.FromRow.html ; https://docs.rs/sqlx/latest/sqlx/macro.query.html
- SQLx pool/tx/migrate: https://docs.rs/sqlx/latest/sqlx/pool/struct.Pool.html ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-core/src/pool/mod.rs ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-core/src/migrate/migrator.rs ; https://docs.rs/sqlx/latest/sqlx/macro.migrate.html
- SQLx features/bundling: https://docs.rs/crate/sqlx/latest/features ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/src/lib.rs ; https://raw.githubusercontent.com/launchbadge/sqlx/main/sqlx-sqlite/Cargo.toml ; https://raw.githubusercontent.com/rusqlite/rusqlite/v0.40.0/libsqlite3-sys/sqlite3/sqlite3.h
- Prisma SQLite engine: https://raw.githubusercontent.com/prisma/prisma-engines/main/quaint/src/connector/sqlite/native/conversion.rs ; https://raw.githubusercontent.com/prisma/prisma-engines/main/quaint/src/connector/sqlite/native/mod.rs ; https://raw.githubusercontent.com/prisma/prisma-engines/main/quaint/src/connector/sqlite/params.rs ; https://www.prisma.io/docs/orm/overview/databases/sqlite
- SQLite docs: https://www.sqlite.org/pragma.html#pragma_foreign_keys ; https://www.sqlite.org/pragma.html#pragma_journal_mode ; https://www.sqlite.org/pragma.html#pragma_busy_timeout ; https://www.sqlite.org/wal.html ; https://www.sqlite.org/lang_expr.html ; https://www.sqlite.org/lang_transaction.html ; https://www.sqlite.org/lang_returning.html ; https://www.sqlite.org/c3ref/changes.html ; https://www.sqlite.org/json1.html ; https://www.sqlite.org/limits.html
- Windows GNU: https://github.com/launchbadge/sqlx/issues/822 ; https://github.com/rusqlite/rusqlite/issues/1735 ; https://github.com/rusqlite/rusqlite/issues/375 ; https://github.com/rusqlite/rusqlite/pull/774 ; https://github.com/rust-lang/rust/issues/109623
