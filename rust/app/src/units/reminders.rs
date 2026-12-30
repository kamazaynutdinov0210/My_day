//! Rust side of `workers/reminders/src/index.ts` (ADR-013: a tokio task inside the exe).
//!
//! The worker's logic is the gated port `rust/reminders-rs/src/port.rs`, compiled in here as-is:
//! `process_due` (`processDueReminders`, SQLite branch, ADR-012), `send_push_to_user` and
//! `send_reminder_email`, generic over `port::Effects`. This file gives them the real effects:
//! - SQL on `Db` with what Prisma 5.22 does on the desktop schema: `DateTime` as INTEGER epoch
//!   ms, `@updatedAt` set to the clock on every update that does not set it, `@default(now())`
//!   and `@default(cuid())` filled by the client, `$transaction([...])` as one `BEGIN IMMEDIATE`
//!   transaction, and `update` failing with `Record to update not found.` when no row matches.
//!   The due query orders by `remindAt` only, like the original: ties come in SQLite's index
//!   order (insertion order for the `(status, remindAt)` index), which the bridge's in-memory
//!   store also uses.
//! - The environment the desktop gives the worker (`apps/desktop/src/services.ts`
//!   `workerEnv()`): the exe's own variables with `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`,
//!   `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` forced to `''`. So in the exe a reminder email
//!   is always skipped (`[MAIL DEV] ...` log line) and Web Push always sends nothing, as in the
//!   desktop app it replaces. SMTP and push delivery themselves are therefore not wired: they
//!   are unreachable, and `send_mail` / `send_push` return an error if ever reached.
//! - web-push 4.0.0's `setVapidDetails` checks (subject URL, key alphabet and length, the
//!   localhost warning), which the bridge's fake leaves out (they belong to the library).
//!
//! `spawn` is `bootstrap()`: one poll, awaited; then a poll every 30 s, each in its own task so a
//! slow poll does not delay the next (`setInterval`). After a stall (sleep, a blocked runtime) one
//! late tick fires, not every missed one, like a libuv repeat timer. A failed later poll logs
//! `Poll failed`. A failed first poll was an unhandled rejection that ended the worker process
//! (the desktop does not restart it): here it logs the error and ends the task. The polls are
//! owned by the task, so aborting its handle stops them all, as killing the worker process did
//! (`stopApiAndWorker` before a backup or restore).
//!
//! Differences from the original:
//! - Error text from the database is SQLx's, not Prisma's. It reaches the log lines and, for a
//!   failed delivery transaction (`SQLITE_BUSY` after the busy timeout, say), `lastError`.
//! - When a poll rejects, the original rejects at its first failure in time and leaves the other
//!   deliveries running unawaited; the port waits for all of them and returns the first failure
//!   in batch order. Every such failure is `Record to update not found.` (a reminder deleted
//!   mid-delivery), so only timing differs: in the first poll the original's process died with
//!   rows still PROCESSING (recovered 10 min after the next start), the task here ends after them.
//! - Nest's `Logger` line is printed in its plain (non-TTY) layout.
//! - A lone surrogate that `message.slice(0, 500)` leaves at the end of `lastError` is stored as
//!   U+FFFD.
//! - On shutdown the task stops but does not close `Db` (shared with the API; the app closes it).

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "spawned by the Rust app entry (wave 11) next to the HTTP server"
    )
)]

#[path = "../../../reminders-rs/src/js.rs"]
#[allow(dead_code, reason = "generated helpers; the port uses a few of them")]
mod js;
#[path = "../../../reminders-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the bridge exports and the in-memory store serve the napi crate and the tests"
)]
mod port;
#[path = "../../../reminders-rs/src/utf16.rs"]
#[allow(dead_code, reason = "generated helpers; the port uses a few of them")]
mod utf16;

use std::collections::HashMap;
use std::hash::{BuildHasher, RandomState};
use std::io::Write as _;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;
use sqlx::Row as _;
use tokio::task::JoinHandle;
use url::Url;

use super::prisma::Db;
use port::{Claimed, Effects, Mail, Retry, Smtp, Subscription, Vapid};

/// `POLL_INTERVAL_MS`.
pub const POLL_INTERVAL: Duration = Duration::from_millis(30_000);
/// `BATCH_SIZE`.
const BATCH_SIZE: i64 = 100;

/// The variables the worker reads.
const ENV_KEYS: [&str; 8] = [
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "EMAIL_FROM",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
];
/// What `services.ts` `workerEnv()` blanks for the worker.
const DESKTOP_BLANKED: [&str; 5] = [
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
];

/// `Date.now()`; also Prisma's `@updatedAt` / `@default(now())` clock.
fn epoch_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        })
}

fn to_base36(mut n: u64, width: usize) -> String {
    let mut digits = Vec::with_capacity(width);
    for _ in 0..width {
        digits.push(char::from_digit((n % 36) as u32, 36).unwrap_or('0'));
        n /= 36;
    }
    digits.iter().rev().collect()
}

/// A Prisma `@default(cuid())` id: `c`, then 24 lowercase base-36 characters (time, counter,
/// process fingerprint, random).
fn cuid(now_ms: i64) -> String {
    static COUNTER: AtomicU32 = AtomicU32::new(0);
    let count = COUNTER.fetch_add(1, Ordering::Relaxed);
    let random = RandomState::new().hash_one((count, now_ms, epoch_millis()));
    format!(
        "c{}{}{}{}",
        to_base36(u64::try_from(now_ms).unwrap_or(0), 8),
        to_base36(u64::from(count), 4),
        to_base36(u64::from(std::process::id()), 4),
        to_base36(random, 8),
    )
}

/// Writes one log line; a closed stdout/stderr is ignored (the worker must not stop on it).
fn print_line(stderr: bool, line: &str) {
    let _ = if stderr {
        writeln!(std::io::stderr(), "{line}")
    } else {
        writeln!(std::io::stdout(), "{line}")
    };
}

/// The worker's environment: `process.env` as the desktop builds it for the worker.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WorkerEnv(HashMap<String, String>);

impl WorkerEnv {
    /// `workerEnv()`: the exe's variables, with SMTP and VAPID credentials blanked.
    pub fn desktop() -> Self {
        let mut vars: HashMap<String, String> = ENV_KEYS
            .iter()
            .filter_map(|key| std::env::var(key).ok().map(|v| ((*key).to_string(), v)))
            .collect();
        for key in DESKTOP_BLANKED {
            vars.insert(key.to_string(), String::new());
        }
        Self(vars)
    }
}

/// The real effects: SQLite through `Db`, the console, and the desktop environment.
#[derive(Clone, Debug)]
pub struct Live {
    db: Db,
    env: Arc<WorkerEnv>,
}

impl Live {
    pub fn new(db: Db, env: WorkerEnv) -> Self {
        Self {
            db,
            env: Arc::new(env),
        }
    }

    /// `prisma.reminder.update({ where: { id }, data })` with `@updatedAt`: P2025 when no row.
    async fn update_reminder(&self, sql: &'static str, binds: Vec<Bind>) -> Result<(), String> {
        let mut query = sqlx::query(sql);
        for bind in binds {
            query = match bind {
                Bind::Int(v) => query.bind(v),
                Bind::Text(v) => query.bind(v),
                Bind::Null => query.bind(None::<String>),
            };
        }
        let done = query
            .execute(self.db.pool())
            .await
            .map_err(|e| e.to_string())?;
        if done.rows_affected() == 1 {
            Ok(())
        } else {
            Err("Record to update not found.".into())
        }
    }
}

enum Bind {
    Int(i64),
    Text(String),
    Null,
}

/// A JS string value (`lastError`) as SQLite text; a lone surrogate becomes U+FFFD.
fn js_text(value: &Value) -> Option<String> {
    match value {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        other => js::string_units(other).map(|units| String::from_utf16_lossy(&units)),
    }
}

impl Effects for Live {
    fn scoped(&self, _reminder_id: &str) -> Self {
        self.clone()
    }

    fn env(&self, key: &str) -> Option<String> {
        self.env.0.get(key).cloned()
    }

    fn console(&self, level: &str, args: Vec<Value>) {
        let line = args
            .iter()
            .map(|a| a.as_str().map_or_else(|| a.to_string(), str::to_string))
            .collect::<Vec<_>>()
            .join(" ");
        print_line(level != "log", &line);
    }

    fn logger(&self, context: &str, message: &str) {
        let now = jiff::ZonedDateTime::now().strftime("%m/%d/%Y, %-I:%M:%S %p");
        let pid = std::process::id();
        print_line(
            false,
            &format!("[Nest] {pid}  - {now}     LOG [{context}] {message}"),
        );
    }

    async fn recover_stale(&self, cutoff: i64) -> Result<(), String> {
        sqlx::query(
            r#"UPDATE "reminders" SET "status" = 'SCHEDULED', "updatedAt" = ?
               WHERE "status" = 'PROCESSING' AND "updatedAt" < ?"#,
        )
        .bind(epoch_millis())
        .bind(cutoff)
        .execute(self.db.pool())
        .await
        .map(drop)
        .map_err(|e| e.to_string())
    }

    async fn due(&self, now: i64, take: i64) -> Result<Vec<String>, String> {
        sqlx::query_scalar(
            r#"SELECT "id" FROM "reminders" WHERE "status" = 'SCHEDULED' AND "remindAt" <= ?
               ORDER BY "remindAt" ASC LIMIT ?"#,
        )
        .bind(now)
        .bind(take)
        .fetch_all(self.db.pool())
        .await
        .map_err(|e| e.to_string())
    }

    async fn claim(&self, id: &str, now: i64) -> Result<bool, String> {
        let done = sqlx::query(
            r#"UPDATE "reminders" SET "status" = 'PROCESSING', "updatedAt" = ?
               WHERE "id" = ? AND "status" = 'SCHEDULED'"#,
        )
        .bind(now)
        .bind(id)
        .execute(self.db.pool())
        .await
        .map_err(|e| e.to_string())?;
        Ok(done.rows_affected() == 1)
    }

    async fn claimed(&self, ids: &[String]) -> Result<Vec<Claimed>, String> {
        let ids = serde_json::to_string(ids).map_err(|e| e.to_string())?;
        let rows = sqlx::query(
            r#"SELECT r."id", r."userId", r."title", r."remindAt", r."channel", r."retryCount",
                      u."id" AS "user", u."email", u."timezone"
               FROM "reminders" r LEFT JOIN "users" u ON u."id" = r."userId"
               WHERE r."id" IN (SELECT value FROM json_each(?))"#,
        )
        .bind(ids)
        .fetch_all(self.db.pool())
        .await
        .map_err(|e| e.to_string())?;
        // Prisma's `include` of the required `user` relation fails the query when the row is missing
        // (foreign keys prevent it; this keeps such a row from being skipped silently).
        if rows
            .iter()
            .any(|row| matches!(row.try_get::<Option<String>, _>("user"), Ok(None)))
        {
            return Err(
                "Inconsistent query result: Field user is required to return data, got `null` instead."
                    .into(),
            );
        }
        rows.iter()
            .map(|row| {
                Ok(Claimed {
                    id: row.try_get("id")?,
                    user_id: row.try_get("userId")?,
                    title: row.try_get("title")?,
                    remind_at: row.try_get("remindAt")?,
                    channel: row.try_get("channel")?,
                    retry_count: row.try_get("retryCount")?,
                    email: row.try_get("email")?,
                    timezone: row.try_get("timezone")?,
                })
            })
            .collect::<Result<_, sqlx::Error>>()
            .map_err(|e| e.to_string())
    }

    async fn deliver(&self, r: &Claimed, now: i64) -> Result<(), String> {
        let clock = epoch_millis();
        let mut tx = self
            .db
            .pool()
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query(
            r#"INSERT INTO "notifications"
               ("id", "userId", "type", "title", "message", "priority", "entityType", "entityId", "createdAt")
               VALUES (?, ?, 'REMINDER', ?, ?, 'NORMAL', 'REMINDER', ?, ?)"#,
        )
        .bind(cuid(clock))
        .bind(&r.user_id)
        .bind(&r.title)
        .bind(format!("Reminder: {}", r.title))
        .bind(&r.id)
        .bind(clock)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
        let done = sqlx::query(
            r#"UPDATE "reminders" SET "status" = 'SENT', "sentAt" = ?, "lastError" = NULL, "updatedAt" = ?
               WHERE "id" = ?"#,
        )
        .bind(now)
        .bind(clock)
        .bind(&r.id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
        if done.rows_affected() != 1 {
            // Dropping `tx` rolls the notification back, as the failed transaction does.
            return Err("Record to update not found.".into());
        }
        tx.commit().await.map_err(|e| e.to_string())
    }

    async fn retry(&self, id: &str, retry: &Retry) -> Result<(), String> {
        let text = |v: &Value| js_text(v).map_or(Bind::Null, Bind::Text);
        match retry {
            Retry::Failed {
                retry_count,
                last_error,
            } => {
                self.update_reminder(
                    r#"UPDATE "reminders" SET "status" = 'FAILED', "retryCount" = ?, "lastError" = ?,
                       "updatedAt" = ? WHERE "id" = ?"#,
                    vec![
                        Bind::Int(*retry_count),
                        text(last_error),
                        Bind::Int(epoch_millis()),
                        Bind::Text(id.to_string()),
                    ],
                )
                .await
            }
            Retry::Scheduled {
                retry_count,
                remind_at,
                last_error,
            } => {
                self.update_reminder(
                    r#"UPDATE "reminders" SET "status" = 'SCHEDULED', "retryCount" = ?, "remindAt" = ?,
                       "lastError" = ?, "updatedAt" = ? WHERE "id" = ?"#,
                    vec![
                        Bind::Int(*retry_count),
                        Bind::Int(*remind_at),
                        text(last_error),
                        Bind::Int(epoch_millis()),
                        Bind::Text(id.to_string()),
                    ],
                )
                .await
            }
        }
    }

    async fn subscriptions(&self, user_id: &str) -> Result<Vec<Subscription>, String> {
        let rows: Vec<(String, String, String, String)> = sqlx::query_as(
            r#"SELECT "id", "endpoint", "p256dh", "auth" FROM "push_subscriptions" WHERE "userId" = ?"#,
        )
        .bind(user_id)
        .fetch_all(self.db.pool())
        .await
        .map_err(|e| e.to_string())?;
        Ok(rows
            .into_iter()
            .map(|(id, endpoint, p256dh, auth)| Subscription {
                id,
                endpoint,
                p256dh,
                auth,
            })
            .collect())
    }

    async fn delete_subscription(&self, id: &str) {
        // `.catch(() => undefined)`.
        let _ = sqlx::query(r#"DELETE FROM "push_subscriptions" WHERE "id" = ?"#)
            .bind(id)
            .execute(self.db.pool())
            .await;
    }

    fn transport(&self, _smtp: &Smtp) {}

    async fn send_mail(&self, _smtp: &Smtp, _mail: &Mail) -> Result<(), String> {
        // Unreachable in the exe: the desktop blanks SMTP_HOST, so no transport is built.
        Err("SMTP delivery is not available in the desktop exe".into())
    }

    fn vapid_details(&self, vapid: &Vapid) -> Result<(), String> {
        check_vapid(self, vapid)
    }

    async fn send_push(
        &self,
        _vapid: &Vapid,
        _sub: &Subscription,
        _payload: &str,
    ) -> Result<(), Option<u16>> {
        // Unreachable in the exe: the desktop blanks the VAPID keys, so nothing is sent.
        Err(None)
    }
}

/// web-push 4.0.0 `setVapidDetails`: `validateSubject`, `validatePublicKey`,
/// `validatePrivateKey`, in that order (`src/vapid-helper.js`).
fn check_vapid<E: Effects>(fx: &E, vapid: &Vapid) -> Result<(), String> {
    let subject = &vapid.subject;
    if subject.is_empty() {
        return Err("No subject set in vapidDetails.subject.".into());
    }
    let Ok(url) = Url::parse(subject) else {
        return Err(format!("Vapid subject is not a valid URL. {subject}"));
    };
    if url.scheme() != "https" && url.scheme() != "mailto" {
        return Err(format!(
            "Vapid subject is not an https: or mailto: URL. {subject}"
        ));
    }
    if url.host_str() == Some("localhost") {
        fx.console(
            "warn",
            vec![Value::from(
                "Vapid subject points to a localhost web URI, which is unsupported by Apple's push \
                 notification server and will result in a BadJwtToken error when sending notifications.",
            )],
        );
    }
    check_key(
        &vapid.public_key,
        65,
        "No key set vapidDetails.publicKey",
        "Vapid public key",
    )?;
    check_key(
        &vapid.private_key,
        32,
        "No key set in vapidDetails.privateKey",
        "Vapid private key",
    )
}

fn check_key(key: &str, bytes: usize, missing: &str, what: &str) -> Result<(), String> {
    if key.is_empty() {
        return Err(missing.into());
    }
    // /^[A-Za-z0-9\-_]+$/
    if !key
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(format!("{what} must be a URL safe Base 64 (without \"=\")"));
    }
    // Buffer.from(key, 'base64url').length: 6 bits a character, a trailing partial byte dropped.
    if key.len() * 3 / 4 != bytes {
        return Err(format!("{what} should be {bytes} bytes long when decoded."));
    }
    Ok(())
}

/// One `processDueReminders(prisma, mailService)` call at the current time.
pub async fn poll(fx: &Live) -> Result<i64, String> {
    port::process_due(fx, epoch_millis(), BATCH_SIZE).await
}

/// `bootstrap()`: poll now, then every 30 s. Abort the handle on shutdown: that also stops the
/// polls in flight.
pub fn spawn(db: Db, env: WorkerEnv) -> JoinHandle<()> {
    spawn_every(Live::new(db, env), POLL_INTERVAL)
}

fn spawn_every(fx: Live, period: Duration) -> JoinHandle<()> {
    tokio::spawn(async move {
        print_line(false, "[reminders-worker] Starting");
        if let Err(err) = poll(&fx).await {
            // An unhandled rejection in the original: the worker process exits.
            print_line(true, &format!("[reminders-worker] {err}"));
            return;
        }
        let mut ticks = tokio::time::interval_at(tokio::time::Instant::now() + period, period);
        ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        // Dropped with this task when its handle is aborted, which aborts every poll in it.
        let mut polls = tokio::task::JoinSet::new();
        loop {
            ticks.tick().await;
            while polls.try_join_next().is_some() {}
            let fx = fx.clone();
            // setInterval does not wait for the last poll to finish.
            polls.spawn(async move {
                if let Err(err) = poll(&fx).await {
                    print_line(true, &format!("[reminders-worker] Poll failed {err}"));
                }
            });
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::Path;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/data/myday.db");
    const NOW: i64 = 1_797_962_700_000; // 2026-12-22T18:05:00Z
    const MIN: i64 = 60_000;

    async fn fixture_copy(dir: &Path) -> Db {
        let file = dir.join("myday.db");
        std::fs::copy(FIXTURE, &file).unwrap();
        Db::open(&format!("file:{}", file.display())).await.unwrap()
    }

    async fn first_user(db: &Db) -> (String, String, String) {
        sqlx::query_as(r#"SELECT "id", "email", "timezone" FROM "users" ORDER BY "id" LIMIT 1"#)
            .fetch_one(db.pool())
            .await
            .unwrap()
    }

    /// (id, channel, status, retryCount, remindAt, updatedAt)
    type Seed = (&'static str, &'static str, &'static str, i64, i64, i64);

    const SEEDS: [Seed; 7] = [
        (
            "rm-browser",
            "BROWSER",
            "SCHEDULED",
            0,
            NOW - MIN,
            NOW - 30 * MIN,
        ),
        (
            "rm-email",
            "EMAIL",
            "SCHEDULED",
            0,
            NOW - 2 * MIN,
            NOW - 30 * MIN,
        ),
        (
            "rm-tg-last",
            "TELEGRAM",
            "SCHEDULED",
            2,
            NOW - 3 * MIN,
            NOW - 30 * MIN,
        ),
        (
            "rm-tg-first",
            "TELEGRAM",
            "SCHEDULED",
            0,
            NOW - 3 * MIN,
            NOW - 30 * MIN,
        ),
        (
            "rm-stale",
            "BROWSER",
            "PROCESSING",
            0,
            NOW - 4 * MIN,
            NOW - 11 * MIN,
        ),
        (
            "rm-fresh",
            "BROWSER",
            "PROCESSING",
            0,
            NOW - 4 * MIN,
            NOW - 9 * MIN,
        ),
        (
            "rm-future",
            "BROWSER",
            "SCHEDULED",
            0,
            NOW + MIN,
            NOW - 30 * MIN,
        ),
    ];

    async fn seed(db: &Db, user: &str) {
        sqlx::query(r#"DELETE FROM "reminders""#)
            .execute(db.pool())
            .await
            .unwrap();
        for (id, channel, status, retry, remind_at, updated_at) in SEEDS {
            sqlx::query(
                r#"INSERT INTO "reminders" ("id", "userId", "title", "remindAt", "channel", "status",
                   "retryCount", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
            )
            .bind(id)
            .bind(user)
            .bind(format!("Title <{id}>"))
            .bind(remind_at)
            .bind(channel)
            .bind(status)
            .bind(retry)
            .bind(updated_at)
            .bind(updated_at)
            .execute(db.pool())
            .await
            .unwrap();
        }
    }

    /// (id, status, retryCount, remindAt, lastError, sentAt)
    type StateRow = (String, String, i64, i64, Option<String>, Option<i64>);
    /// (id, entityId, title, message, createdAt, read)
    type NoteRow = (String, String, String, String, i64, bool);

    /// The `StateRow` of every reminder, by id.
    async fn states(db: &Db) -> Vec<Value> {
        let rows: Vec<StateRow> = sqlx::query_as(
            r#"SELECT "id", "status", "retryCount", "remindAt", "lastError", "sentAt"
               FROM "reminders" ORDER BY "id""#,
        )
        .fetch_all(db.pool())
        .await
        .unwrap();
        rows.into_iter()
            .map(|(id, status, retry, remind_at, last_error, sent_at)| {
                json!([id, status, retry, remind_at, last_error, sent_at])
            })
            .collect()
    }

    #[tokio::test]
    async fn sqlite_effects_end_where_the_gated_in_memory_run_ends() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path()).await;
        let (user, email, timezone) = first_user(&db).await;
        seed(&db, &user).await;
        let before = epoch_millis();
        let fx = Live::new(db.clone(), WorkerEnv::default());
        let delivered = port::process_due(&fx, NOW, BATCH_SIZE).await.unwrap();

        // The same scenario through the bridge export (the in-memory store `diff` proved).
        let scenario = json!({
            "now": NOW,
            "users": [{ "id": user, "email": email, "timezone": timezone }],
            "reminders": SEEDS.iter().map(|(id, channel, status, retry, remind_at, updated_at)| json!({
                "id": id, "userId": user, "title": format!("Title <{id}>"), "remindAt": remind_at,
                "channel": channel, "status": status, "retryCount": retry, "updatedAt": updated_at,
            })).collect::<Vec<_>>(),
        });
        let mem = futures::FutureExt::now_or_never(port::process_due_reminders_once(
            scenario.to_string(),
        ))
        .unwrap()
        .unwrap();
        assert_eq!(delivered, mem["result"].as_i64().unwrap());
        assert_eq!(delivered, 3); // browser, email (SMTP skipped), stale -> recovered
        let mut expected: Vec<Value> = mem["state"]["reminders"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| {
                json!([
                    r["id"],
                    r["status"],
                    r["retryCount"],
                    r["remindAt"],
                    r["lastError"],
                    r["sentAt"]
                ])
            })
            .collect();
        expected.sort_by(|a, b| a[0].as_str().cmp(&b[0].as_str()));
        assert_eq!(states(&db).await, expected);

        let notes: Vec<NoteRow> = sqlx::query_as(
            r#"SELECT "id", "entityId", "title", "message", "createdAt", "read" FROM "notifications"
               WHERE "entityType" = 'REMINDER' AND "createdAt" >= ? ORDER BY "entityId""#,
        )
        .bind(before)
        .fetch_all(db.pool())
        .await
        .unwrap();
        let ids: Vec<&str> = notes.iter().map(|n| n.1.as_str()).collect();
        assert_eq!(ids, ["rm-browser", "rm-email", "rm-stale"]);
        for (id, entity, title, message, created, read) in &notes {
            assert!(id.starts_with('c') && id.len() == 25, "cuid {id}");
            assert_eq!(title, &format!("Title <{entity}>"));
            assert_eq!(message, &format!("Reminder: {title}"));
            assert!(*created >= before && !read);
        }
        // `@updatedAt`: every touched row now carries the clock, untouched ones keep theirs.
        let (future_updated,): (i64,) =
            sqlx::query_as(r#"SELECT "updatedAt" FROM "reminders" WHERE "id" = 'rm-future'"#)
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(future_updated, NOW - 30 * MIN);
        db.close().await;
    }

    #[tokio::test]
    async fn claims_only_scheduled_rows_and_rolls_back_a_failed_delivery() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path()).await;
        let (user, ..) = first_user(&db).await;
        seed(&db, &user).await;
        let fx = Live::new(db.clone(), WorkerEnv::default());
        assert!(fx.claim("rm-browser", NOW).await.unwrap());
        assert!(!fx.claim("rm-browser", NOW).await.unwrap());
        assert!(!fx.claim("missing", NOW).await.unwrap());
        assert_eq!(fx.due(NOW, 2).await.unwrap(), ["rm-tg-last", "rm-tg-first"]);
        let ghost = Claimed {
            id: "missing".into(),
            user_id: user.clone(),
            title: "t".into(),
            remind_at: NOW,
            channel: "BROWSER".into(),
            retry_count: 0,
            email: String::new(),
            timezone: String::new(),
        };
        let count = |db: Db| async move {
            let (n,): (i64,) = sqlx::query_as(
                r#"SELECT count(*) FROM "notifications" WHERE "entityId" = 'missing'"#,
            )
            .fetch_one(db.pool())
            .await
            .unwrap();
            n
        };
        assert_eq!(
            fx.deliver(&ghost, NOW).await.unwrap_err(),
            "Record to update not found."
        );
        assert_eq!(count(db.clone()).await, 0);
        assert_eq!(
            fx.retry(
                "missing",
                &Retry::Failed {
                    retry_count: 3,
                    last_error: Value::Null
                }
            )
            .await
            .unwrap_err(),
            "Record to update not found."
        );
        db.close().await;
    }

    #[test]
    fn desktop_env_blanks_smtp_and_vapid() {
        let env = WorkerEnv::desktop();
        for key in DESKTOP_BLANKED {
            assert_eq!(env.0.get(key).map(String::as_str), Some(""), "{key}");
        }
    }

    #[tokio::test]
    async fn vapid_checks_follow_web_push() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&format!("file:{}", dir.path().join("v.db").display()))
            .await
            .unwrap();
        let fx = Live::new(db.clone(), WorkerEnv::default());
        let vapid = |subject: &str, public: &str, private: &str| Vapid {
            subject: subject.into(),
            public_key: public.into(),
            private_key: private.into(),
        };
        let (public, private) = ("B".to_string() + &"A".repeat(86), "A".repeat(43));
        assert_eq!(
            check_vapid(&fx, &vapid("mailto:x@y", &public, &private)),
            Ok(())
        );
        assert_eq!(
            check_vapid(&fx, &vapid("not a url", &public, &private)).unwrap_err(),
            "Vapid subject is not a valid URL. not a url"
        );
        assert_eq!(
            check_vapid(&fx, &vapid("http://x", &public, &private)).unwrap_err(),
            "Vapid subject is not an https: or mailto: URL. http://x"
        );
        assert_eq!(
            check_vapid(&fx, &vapid("mailto:x", &format!("{public}="), &private)).unwrap_err(),
            "Vapid public key must be a URL safe Base 64 (without \"=\")"
        );
        assert_eq!(
            check_vapid(&fx, &vapid("mailto:x", &public[..86], &private)).unwrap_err(),
            "Vapid public key should be 65 bytes long when decoded."
        );
        assert_eq!(
            check_vapid(&fx, &vapid("mailto:x", &public, &private[..42])).unwrap_err(),
            "Vapid private key should be 32 bytes long when decoded."
        );
        db.close().await;
    }

    #[test]
    fn cuids_are_prisma_shaped() {
        let id = cuid(NOW);
        assert_eq!(id.len(), 25);
        assert!(id.starts_with('c'));
        assert!(
            id.bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        );
    }

    #[tokio::test]
    async fn a_reminder_without_its_user_fails_the_poll() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path()).await;
        let (user, ..) = first_user(&db).await;
        seed(&db, &user).await;
        let mut conn = db.pool().acquire().await.unwrap();
        sqlx::query("PRAGMA foreign_keys = OFF")
            .execute(&mut *conn)
            .await
            .unwrap();
        sqlx::query(r#"UPDATE "reminders" SET "userId" = 'ghost' WHERE "id" = 'rm-email'"#)
            .execute(&mut *conn)
            .await
            .unwrap();
        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&mut *conn)
            .await
            .unwrap();
        drop(conn);
        let fx = Live::new(db.clone(), WorkerEnv::default());
        let claimed = fx
            .claimed(&["rm-browser".into(), "rm-email".into()])
            .await
            .unwrap_err();
        assert!(
            claimed.starts_with("Inconsistent query result"),
            "{claimed}"
        );
        db.close().await;
    }

    #[tokio::test]
    async fn aborting_stops_the_polling() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path()).await;
        let (user, ..) = first_user(&db).await;
        seed(&db, &user).await;
        sqlx::query(r#"UPDATE "reminders" SET "remindAt" = 4102444800000"#)
            .execute(db.pool())
            .await
            .unwrap();
        let handle = spawn_every(
            Live::new(db.clone(), WorkerEnv::default()),
            Duration::from_millis(40),
        );
        tokio::time::sleep(Duration::from_millis(150)).await;
        handle.abort();
        assert!(handle.await.unwrap_err().is_cancelled());
        sqlx::query(r#"UPDATE "reminders" SET "remindAt" = 0 WHERE "id" = 'rm-browser'"#)
            .execute(db.pool())
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        let (status,): (String,) =
            sqlx::query_as(r#"SELECT "status" FROM "reminders" WHERE "id" = 'rm-browser'"#)
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(status, "SCHEDULED");
        db.close().await;
    }

    #[tokio::test]
    async fn spawn_polls_at_start() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path()).await;
        let (user, ..) = first_user(&db).await;
        seed(&db, &user).await;
        sqlx::query(r#"UPDATE "reminders" SET "remindAt" = 0 WHERE "id" = 'rm-browser'"#)
            .execute(db.pool())
            .await
            .unwrap();
        let handle = spawn(db.clone(), WorkerEnv::default());
        let mut sent = 0;
        for _ in 0..100 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            let (n,): (i64,) = sqlx::query_as(
                r#"SELECT count(*) FROM "reminders" WHERE "status" = 'SENT' AND "id" = 'rm-browser'"#,
            )
                    .fetch_one(db.pool())
                    .await
                    .unwrap();
            sent = n;
            if sent > 0 {
                break;
            }
        }
        handle.abort();
        assert_eq!(sent, 1);
        db.close().await;
    }
}
