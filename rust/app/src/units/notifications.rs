//! Rust side of `workers/notifications/src/index.ts` (ADR-013: a tokio task inside the exe).
//!
//! The worker deletes notifications whose `expiresAt` is before now, once at start and every
//! 60 s, logs the count when it is above 0, logs failures and keeps going. It never crashes.
//!
//! SQL: the statement Prisma 5.22 logs for `notification.deleteMany({ where: { expiresAt: { lt:
//! now } } })` on the desktop schema, with `now` bound as integer epoch milliseconds, the way
//! Prisma stores `DateTime` in SQLite. Pinned by `tests/notifications/prisma-delete.json`,
//! recorded from the real client by `tests/notifications/prisma-delete.mjs`: integer and real
//! values below the cutoff are deleted; equal values, NULL, TEXT and BLOB values are not (SQLite
//! orders every number before every text and blob).
//! Prisma's query log shows the param as `"2026-12-23 04:26:40 UTC"`, but that is only how it
//! prints dates: a text bind would delete every numeric row (numbers sort before text), and the
//! golden keeps `x-int-equal`, `x-int-future` and `x-int-max`, so the bound value is numeric ms.
//! Golden rows labelled `text` that look like numbers (`"1700000000000"`, `"1.7e12"`) are stored
//! as numbers: the `DATETIME` column has NUMERIC affinity, which converts them on insert.
//!
//! Differences from the original, none visible to the app:
//! - Cleanups run one after another. `setInterval` starts the next one after 60 s even while the
//!   last is still running; here a cleanup that takes longer than 60 s delays the next tick.
//! - The failure line carries SQLx's error text, not Prisma's (`Invalid prisma...` message).
//! - On shutdown the task stops but does not close `Db`: the worker had its own `PrismaClient`,
//!   while `Db` is shared with the API, so the app closes it (`Db::close`) after the task ends.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "spawned by the Rust app entry (wave 11) next to the HTTP server"
    )
)]

use std::future::Future;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tokio::task::JoinHandle;
use tokio::time::{Instant, MissedTickBehavior};

use super::prisma::Db;

/// `POLL_INTERVAL_MS`.
pub const POLL_INTERVAL: Duration = Duration::from_millis(60_000);

/// What Prisma 5.22 sends for the worker's `deleteMany` (SQLite).
const DELETE_EXPIRED: &str =
    "DELETE FROM `main`.`notifications` WHERE `main`.`notifications`.`expiresAt` < ?";

/// One worker log line: `console.log` goes to stdout, `console.error` to stderr.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Line {
    Out(String),
    Err(String),
}

impl Line {
    /// Writes the line. A closed stdout/stderr is ignored: `println!` would panic and end the
    /// task, and the worker must never stop.
    fn print(self) {
        use std::io::Write as _;
        let _ = match self {
            Self::Out(line) => writeln!(std::io::stdout().lock(), "{line}"),
            Self::Err(line) => writeln!(std::io::stderr().lock(), "{line}"),
        };
    }
}

/// `new Date()` as epoch milliseconds (`Date.now()`, floored).
fn epoch_millis() -> i64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(after) => i64::try_from(after.as_millis()).unwrap_or(i64::MAX),
        Err(before) => {
            let ms = before.duration().as_nanos().div_ceil(1_000_000);
            i64::try_from(ms).map_or(i64::MIN, |ms| -ms)
        }
    }
}

/// `prisma.notification.deleteMany({ where: { expiresAt: { lt: now } } })`: the number of
/// notifications deleted.
pub async fn delete_expired(db: &Db, now_ms: i64) -> Result<u64, sqlx::Error> {
    let done = sqlx::query(DELETE_EXPIRED)
        .bind(now_ms)
        .execute(db.pool())
        .await?;
    Ok(done.rows_affected())
}

/// `cleanupExpired` at `now_ms`: the line it logs, if any. Never fails.
async fn cleanup_at(db: &Db, now_ms: i64) -> Option<Line> {
    match delete_expired(db, now_ms).await {
        Ok(0) => None,
        Ok(count) => Some(Line::Out(format!(
            "[notifications-worker] Removed {count} expired notifications"
        ))),
        // console.error(label, message) joins its arguments with one space.
        Err(err) => Some(Line::Err(format!(
            "[notifications-worker] Cleanup failed {err}"
        ))),
    }
}

/// `cleanupExpired`: deletes expired notifications now and logs the result. Never fails.
pub async fn cleanup_expired(db: &Db) {
    if let Some(line) = cleanup_at(db, epoch_millis()).await {
        line.print();
    }
}

/// `main`: logs `Starting`, cleans up once, then every `period` until `shutdown` resolves.
async fn run(
    db: Db,
    period: Duration,
    shutdown: impl Future<Output = ()>,
    mut log: impl FnMut(Line),
) {
    log(Line::Out("[notifications-worker] Starting".to_owned()));
    let worker = async {
        if let Some(line) = cleanup_at(&db, epoch_millis()).await {
            log(line);
        }
        // setInterval starts after the first cleanup has finished.
        let mut ticks = tokio::time::interval_at(Instant::now() + period, period);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            ticks.tick().await;
            if let Some(line) = cleanup_at(&db, epoch_millis()).await {
                log(line);
            }
        }
    };
    tokio::select! {
        () = shutdown => {}
        () = worker => {}
    }
}

/// Starts the worker as a tokio task; it ends when `shutdown` resolves (the SIGTERM handler).
/// The caller closes `db` afterwards.
pub fn spawn(db: Db, shutdown: impl Future<Output = ()> + Send + 'static) -> JoinHandle<()> {
    tokio::spawn(run(db, POLL_INTERVAL, shutdown, Line::print))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use std::sync::{Arc, Mutex};

    use serde_json::Value;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/data/myday.db");
    const GOLDEN: &str = include_str!("../../tests/notifications/prisma-delete.json");

    async fn fixture_copy() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("with space").join("myday.db");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::copy(FIXTURE, &file).unwrap();
        let db = Db::open(&format!("file:{}", file.display())).await.unwrap();
        (dir, db)
    }

    async fn user_id(db: &Db) -> String {
        sqlx::query_scalar("SELECT userId FROM notifications LIMIT 1")
            .fetch_one(db.pool())
            .await
            .unwrap()
    }

    async fn ids(db: &Db) -> BTreeSet<String> {
        sqlx::query_scalar::<_, String>("SELECT id FROM notifications")
            .fetch_all(db.pool())
            .await
            .unwrap()
            .into_iter()
            .collect()
    }

    /// Inserts a notification whose `expiresAt` is stored as the golden file's `value`.
    async fn insert(db: &Db, user: &str, id: &str, value: &Value) {
        let q = sqlx::query(
            "INSERT INTO notifications (id, userId, type, title, message, createdAt, expiresAt) \
             VALUES (?, ?, 'SYSTEM', 't', 'm', 0, ?)",
        )
        .bind(id)
        .bind(user);
        let q = match value {
            Value::Null => q.bind(None::<i64>),
            Value::Object(v) if v.contains_key("int") => {
                let int = &v["int"];
                q.bind(
                    int.as_i64()
                        .unwrap_or_else(|| int.as_str().unwrap().parse().unwrap()),
                )
            }
            Value::Object(v) if v.contains_key("real") => q.bind(v["real"].as_f64().unwrap()),
            Value::Object(v) if v.contains_key("text") => {
                q.bind(v["text"].as_str().unwrap().to_owned())
            }
            Value::Object(v) if v.contains_key("blob") => {
                let hex = v["blob"].as_str().unwrap();
                let bytes: Vec<u8> = (0..hex.len())
                    .step_by(2)
                    .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
                    .collect();
                q.bind(bytes)
            }
            other => panic!("unknown stored value {other}"),
        };
        q.execute(db.pool()).await.unwrap();
    }

    #[test]
    fn sql_is_what_prisma_sends() {
        let golden: Value = serde_json::from_str(GOLDEN).unwrap();
        assert_eq!(golden["prisma"], "5.22.0");
        let queries = golden["queries"].as_array().unwrap();
        assert_eq!(queries.len(), 1);
        assert_eq!(queries[0]["sql"], DELETE_EXPIRED);
    }

    #[tokio::test]
    async fn deletes_the_rows_prisma_deletes() {
        let golden: Value = serde_json::from_str(GOLDEN).unwrap();
        let (_dir, db) = fixture_copy().await;
        let user = user_id(&db).await;
        for row in golden["rows"].as_array().unwrap() {
            insert(&db, &user, row["id"].as_str().unwrap(), &row["value"]).await;
        }
        let before = ids(&db).await;

        let count = delete_expired(&db, golden["cutoffMs"].as_i64().unwrap())
            .await
            .unwrap();

        let after = ids(&db).await;
        let deleted: BTreeSet<String> = before.difference(&after).cloned().collect();
        let expected: BTreeSet<String> = golden["deleted"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| id.as_str().unwrap().to_owned())
            .collect();
        assert_eq!(deleted, expected);
        // The golden itself proves `<` on numeric ms: equal, later, text and blob rows stay.
        for kept in [
            "x-int-equal",
            "x-real-equal",
            "x-int-future",
            "x-int-max",
            "x-text-iso-past",
            "x-blob",
        ] {
            assert!(!expected.contains(kept), "{kept}");
        }
        assert!(expected.contains("x-int-past") && expected.contains("x-real-past"));
        assert_eq!(count, golden["count"].as_u64().unwrap());
        // NULL `expiresAt` never expires; the fixture's own rows (2099) stay.
        assert!(after.contains("x-null"));
        assert!(after.contains("clh000000000000000000901"));
        db.close().await;
    }

    #[tokio::test]
    async fn logs_like_cleanup_expired() {
        let (_dir, db) = fixture_copy().await;
        let user = user_id(&db).await;
        let now = epoch_millis();
        assert_eq!(cleanup_at(&db, now).await, None, "nothing expired: no line");
        insert(&db, &user, "a", &serde_json::json!({ "int": now - 1 })).await;
        insert(&db, &user, "b", &serde_json::json!({ "int": now - 60_000 })).await;
        assert_eq!(
            cleanup_at(&db, now).await,
            Some(Line::Out(
                "[notifications-worker] Removed 2 expired notifications".to_owned()
            ))
        );

        sqlx::query("DROP TABLE notifications")
            .execute(db.pool())
            .await
            .unwrap();
        let Some(Line::Err(line)) = cleanup_at(&db, now).await else {
            panic!("a failed cleanup logs to stderr");
        };
        assert!(
            line.starts_with("[notifications-worker] Cleanup failed ")
                && line.contains("no such table"),
            "{line}"
        );
        db.close().await;
    }

    #[tokio::test]
    async fn runs_at_start_then_every_period_and_survives_failures() {
        let (_dir, db) = fixture_copy().await;
        let user = user_id(&db).await;
        insert(&db, &user, "old", &serde_json::json!({ "int": 1 })).await;

        let lines = Arc::new(Mutex::new(Vec::new()));
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let task = tokio::spawn(run(
            db.clone(),
            Duration::from_millis(100),
            async {
                let _ = stopped.await;
            },
            {
                let lines = Arc::clone(&lines);
                move |line| lines.lock().unwrap().push(line)
            },
        ));

        let wait_for = |n: usize| {
            let lines = Arc::clone(&lines);
            async move {
                for _ in 0..200 {
                    if lines.lock().unwrap().len() >= n {
                        return;
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                panic!("only {:?}", lines.lock().unwrap());
            }
        };

        // Start-up: `Starting`, then the first cleanup.
        wait_for(2).await;
        // A row that expires later is removed by a periodic tick.
        insert(
            &db,
            &user,
            "later",
            &serde_json::json!({ "int": epoch_millis() - 1 }),
        )
        .await;
        wait_for(3).await;
        // A failing tick logs and the loop goes on.
        sqlx::query("ALTER TABLE notifications RENAME TO gone")
            .execute(db.pool())
            .await
            .unwrap();
        wait_for(4).await;
        sqlx::query("ALTER TABLE gone RENAME TO notifications")
            .execute(db.pool())
            .await
            .unwrap();
        insert(&db, &user, "again", &serde_json::json!({ "int": 5 })).await;
        let deleted_again = async {
            for _ in 0..200 {
                if !ids(&db).await.contains("again") {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("the loop stopped after a failure");
        };
        deleted_again.await;

        stop.send(()).unwrap();
        tokio::time::timeout(Duration::from_secs(5), task)
            .await
            .expect("the task ends on shutdown")
            .unwrap();

        let lines = lines.lock().unwrap().clone();
        assert_eq!(
            lines[..3],
            [
                Line::Out("[notifications-worker] Starting".to_owned()),
                Line::Out("[notifications-worker] Removed 1 expired notifications".to_owned()),
                Line::Out("[notifications-worker] Removed 1 expired notifications".to_owned()),
            ]
        );
        assert!(
            matches!(&lines[3], Line::Err(l) if l.starts_with("[notifications-worker] Cleanup failed ")),
            "{lines:?}"
        );
        assert_eq!(
            lines.last(),
            Some(&Line::Out(
                "[notifications-worker] Removed 1 expired notifications".to_owned()
            ))
        );
        // Shutdown leaves the shared pool open for the app to close.
        assert!(!db.pool().is_closed());
        db.close().await;
    }

    #[tokio::test]
    async fn spawned_task_stops_on_shutdown() {
        let (_dir, db) = fixture_copy().await;
        let user = user_id(&db).await;
        insert(&db, &user, "old", &serde_json::json!({ "int": 1 })).await;
        cleanup_expired(&db).await;
        assert!(!ids(&db).await.contains("old"));

        assert_eq!(POLL_INTERVAL, Duration::from_secs(60));
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let task = spawn(db.clone(), async {
            let _ = stopped.await;
        });
        stop.send(()).unwrap();
        tokio::time::timeout(Duration::from_secs(5), task)
            .await
            .expect("the task ends on shutdown")
            .unwrap();
        db.close().await;
    }

    #[test]
    fn epoch_millis_is_date_now() {
        let before = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis();
        let now = u128::try_from(epoch_millis()).unwrap();
        assert!(now >= before && now - before < 1000);
    }
}
