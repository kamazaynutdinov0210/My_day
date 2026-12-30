//! Rust side of `workers/analytics/src/index.ts` (ADR-013, ADR-029).
//!
//! `snapshot` upserts one `DAY` row in `analytics_snapshots` per user for the user's current
//! calendar day (in `users.timezone`, `Asia/Tashkent` when empty), with the same four counts and
//! the same SQLite comparisons Prisma 5.22 makes (dates are INTEGER epoch milliseconds). `spawn`
//! is the worker: one snapshot at start, then one every 24 hours; a failed snapshot is logged and
//! retried on the next tick. The worker's `zonedDayRange` is `packages/types/src/time.ts`'s (same
//! code), so it comes from the gated `rust/time-rs` port.
//!
//! Checked against `tests/analytics/trace.json`, recorded from the real worker on fixture copies
//! by `tests/analytics/trace.mjs`.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "started by the exe's worker set once `Db` is opened in main (wave 11)"
    )
)]

#[path = "../../../time-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated time.ts port; only `zoned_day_range` is used here"
)]
mod time;

use std::hash::{BuildHasher, RandomState};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use super::prisma::Db;

/// `POLL_INTERVAL_MS`.
const POLL_INTERVAL: Duration = Duration::from_millis(24 * 60 * 60 * 1000);
/// `user.timezone || 'Asia/Tashkent'`.
const DEFAULT_ZONE: &str = "Asia/Tashkent";

/// `Date.now()`; also Prisma's `@default(now())` clock.
fn epoch_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        })
}

/// `new Date(iso).getTime()` for the `toISOString()` text `zonedDayRange` returns.
fn parse_iso(range: &Value, field: &str) -> Result<i64, String> {
    let text = range[field]
        .as_str()
        .ok_or_else(|| format!("zonedDayRange returned no `{field}`"))?;
    text.parse::<jiff::Timestamp>()
        .map(|t| t.as_millisecond())
        .map_err(|err| format!("RangeError: Invalid time value ({text}: {err})"))
}

/// The `Float` value Prisma 5.22 writes to SQLite: rounded to 16 significant digits (1/7 is
/// stored as `0.1428571428571428`). Measured on ~2200 fractional values with the bundled client.
fn prisma_float(value: f64) -> f64 {
    format!("{value:.15e}").parse().unwrap_or(value)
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

async fn count(
    db: &Db,
    sql: &'static str,
    user_id: &str,
    bounds: &[i64],
) -> Result<i64, sqlx::Error> {
    let mut query = sqlx::query_scalar(sql).bind(user_id);
    for bound in bounds {
        query = query.bind(bound);
    }
    query.fetch_one(db.pool()).await
}

/// `snapshot()` with `new Date()` passed in as `now_ms`. Returns the number of users snapshotted,
/// or the error that stopped the loop (users before it keep their rows, as in the original).
pub async fn snapshot(db: &Db, now_ms: i64) -> Result<usize, String> {
    let users: Vec<(String, String)> = sqlx::query_as("SELECT id, timezone FROM users")
        .fetch_all(db.pool())
        .await
        .map_err(|err| err.to_string())?;
    for (user_id, timezone) in &users {
        let zone = if timezone.is_empty() {
            DEFAULT_ZONE
        } else {
            timezone
        };
        let range = time::zoned_day_range(zone.to_owned(), json!(now_ms))?;
        let (start, end) = (parse_iso(&range, "from")?, parse_iso(&range, "to")?);

        let (day, until_now) = ([start, end], [now_ms]);
        let (completed, overdue, total, habits_completed) = tokio::try_join!(
            count(
                db,
                "SELECT COUNT(*) FROM tasks WHERE userId = ? AND status = 'COMPLETED' \
                 AND completedAt >= ? AND completedAt < ?",
                user_id,
                &day,
            ),
            count(
                db,
                "SELECT COUNT(*) FROM tasks WHERE userId = ? AND status <> 'COMPLETED' \
                 AND dueDate < ?",
                user_id,
                &until_now,
            ),
            count(
                db,
                "SELECT COUNT(*) FROM tasks WHERE userId = ?",
                user_id,
                &[]
            ),
            count(
                db,
                "SELECT COUNT(*) FROM habit_logs WHERE userId = ? AND status = 'COMPLETED' \
                 AND date >= ? AND date < ?",
                user_id,
                &day,
            ),
        )
        .map_err(|err| err.to_string())?;
        let completion_rate = prisma_float(if total > 0 {
            completed as f64 / total as f64
        } else {
            0.0
        });

        sqlx::query(
            "INSERT INTO analytics_snapshots (id, userId, period, periodStart, periodEnd, \
             tasksCompleted, tasksOverdue, completionRate, scheduledMinutes, actualMinutes, \
             meetingMinutes, focusMinutes, habitsCompleted, computedAt) \
             VALUES (?, ?, 'DAY', ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?) \
             ON CONFLICT (userId, period, periodStart) DO UPDATE SET \
             tasksCompleted = excluded.tasksCompleted, tasksOverdue = excluded.tasksOverdue, \
             completionRate = excluded.completionRate, habitsCompleted = excluded.habitsCompleted",
        )
        .bind(cuid(now_ms))
        .bind(user_id)
        .bind(start)
        .bind(end)
        .bind(completed)
        .bind(overdue)
        .bind(completion_rate)
        .bind(habits_completed)
        .bind(epoch_millis())
        .execute(db.pool())
        .await
        .map_err(|err| err.to_string())?;
    }
    Ok(users.len())
}

async fn snapshot_logged(db: &Db) {
    match snapshot(db, epoch_millis()).await {
        Ok(users) => println!("[analytics-worker] Snapshotted {users} users"),
        // A failed snapshot must not stop the worker; it retries on the next poll.
        Err(err) => eprintln!("[analytics-worker] Snapshot failed {err}"),
    }
}

/// `main()`: snapshot now, then every 24 hours. Abort the handle on shutdown.
pub fn spawn(db: Db) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        println!("[analytics-worker] Starting");
        snapshot_logged(&db).await;
        let mut ticks =
            tokio::time::interval_at(tokio::time::Instant::now() + POLL_INTERVAL, POLL_INTERVAL);
        loop {
            ticks.tick().await;
            snapshot_logged(&db).await;
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::path::Path;

    const TRACE: &str = include_str!("../../tests/analytics/trace.json");
    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/data/myday.db");
    const ROWS: &str = "SELECT id, userId, period, periodStart, typeof(periodStart), periodEnd, \
        tasksCompleted, tasksOverdue, completionRate, scheduledMinutes, actualMinutes, \
        meetingMinutes, focusMinutes, habitsCompleted, computedAt, typeof(computedAt) \
        FROM analytics_snapshots ORDER BY userId, period, periodStart";

    struct Row {
        id: String,
        user_id: String,
        period: String,
        period_start: i64,
        start_type: String,
        period_end: i64,
        tasks_completed: i64,
        tasks_overdue: i64,
        completion_rate: f64,
        scheduled_minutes: i64,
        actual_minutes: i64,
        meeting_minutes: i64,
        focus_minutes: i64,
        habits_completed: i64,
        computed_at: i64,
        computed_type: String,
    }

    async fn rows(db: &Db) -> Vec<Row> {
        use sqlx::Row as _;
        let rows = sqlx::query(ROWS).fetch_all(db.pool()).await.unwrap();
        rows.iter()
            .map(|r| Row {
                id: r.get(0),
                user_id: r.get(1),
                period: r.get(2),
                period_start: r.get(3),
                start_type: r.get(4),
                period_end: r.get(5),
                tasks_completed: r.get(6),
                tasks_overdue: r.get(7),
                completion_rate: r.get(8),
                scheduled_minutes: r.get(9),
                actual_minutes: r.get(10),
                meeting_minutes: r.get(11),
                focus_minutes: r.get(12),
                habits_completed: r.get(13),
                computed_at: r.get(14),
                computed_type: r.get(15),
            })
            .collect()
    }

    /// `Date.prototype.toISOString` for an epoch-millisecond value.
    fn iso(ms: i64) -> String {
        let t = jiff::Timestamp::from_millisecond(ms).unwrap();
        let d = jiff::tz::TimeZone::UTC.to_datetime(t);
        format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
            d.year(),
            d.month(),
            d.day(),
            d.hour(),
            d.minute(),
            d.second(),
            d.millisecond()
        )
    }

    /// Numbers as `f64`, so `0` and `0.0` compare equal like JS numbers.
    fn numbers_as_f64(value: Value) -> Value {
        match value {
            Value::Number(n) => json!(n.as_f64().unwrap()),
            Value::Object(o) => o.into_iter().map(|(k, v)| (k, numbers_as_f64(v))).collect(),
            Value::Array(a) => a.into_iter().map(numbers_as_f64).collect(),
            other => other,
        }
    }

    /// The trace's view of a row: fixed (`pre…`) rows exact, others `kept` / `new` against the
    /// row with the same key before the run.
    fn traced(row: &Row, before: &[Row]) -> Value {
        let fixed = row.id.starts_with("pre");
        if !fixed {
            assert!(is_cuid(&row.id), "id {}", row.id);
        }
        let kept = before.iter().any(|b| {
            (&b.user_id, &b.period, b.period_start) == (&row.user_id, &row.period, row.period_start)
                && b.id == row.id
                && b.computed_at == row.computed_at
        });
        let mark = if kept { "kept" } else { "new" };
        numbers_as_f64(json!({
            "id": if fixed { json!(row.id) } else { json!(mark) },
            "userId": row.user_id,
            "period": row.period,
            "periodStart": iso(row.period_start),
            "startType": row.start_type,
            "periodEnd": iso(row.period_end),
            "tasksCompleted": row.tasks_completed,
            "tasksOverdue": row.tasks_overdue,
            "completionRate": row.completion_rate,
            "scheduledMinutes": row.scheduled_minutes,
            "actualMinutes": row.actual_minutes,
            "meetingMinutes": row.meeting_minutes,
            "focusMinutes": row.focus_minutes,
            "habitsCompleted": row.habits_completed,
            "computedAt": if fixed { json!(iso(row.computed_at)) } else { json!(mark) },
            "computedType": row.computed_type,
        }))
    }

    fn is_cuid(id: &str) -> bool {
        id.len() == 25
            && id.starts_with('c')
            && id
                .bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase())
    }

    async fn fixture_copy(dir: &Path, name: &str) -> Db {
        let file = dir.join(name);
        std::fs::copy(FIXTURE, &file).unwrap();
        Db::open(&format!("file:{}", file.display())).await.unwrap()
    }

    async fn execute_all(db: &Db, statements: &Value) {
        for sql in statements.as_array().unwrap() {
            sqlx::query(sqlx::AssertSqlSafe(sql.as_str().unwrap().to_owned()))
                .execute(db.pool())
                .await
                .unwrap();
        }
    }

    #[tokio::test]
    async fn matches_the_recorded_worker() {
        let trace: Value = serde_json::from_str(TRACE).unwrap();
        assert_eq!(trace["prisma"], "5.22.0");
        let dir = tempfile::tempdir().unwrap();
        let mut runs = 0;
        for (s, scenario) in trace["scenarios"].as_array().unwrap().iter().enumerate() {
            let db = fixture_copy(dir.path(), &format!("s{s}.db")).await;
            execute_all(&db, &scenario["setup"]).await;
            let mut before: Vec<Row> = Vec::new();
            for (r, run) in scenario["runs"].as_array().unwrap().iter().enumerate() {
                if r == 1 {
                    execute_all(&db, &scenario["between"]).await;
                }
                let now = run["now"].as_i64().unwrap();
                let result = snapshot(&db, now).await;
                match run["snapshotted"].as_u64() {
                    Some(users) => assert_eq!(result, Ok(users as usize), "scenario {s} run {r}"),
                    None => assert!(result.is_err(), "scenario {s} run {r}: {result:?}"),
                }
                let rows = rows(&db).await;
                let got: Vec<Value> = rows.iter().map(|row| traced(row, &before)).collect();
                let want = numbers_as_f64(run["rows"].clone());
                assert_eq!(Value::Array(got), want, "scenario {s} run {r}");
                before = rows;
                runs += 1;
            }
            db.close().await;
        }
        assert_eq!(runs, 89);
    }

    #[test]
    fn floats_round_like_prisma() {
        for (value, stored) in [
            (1.0 / 7.0, 0.142_857_142_857_142_8),
            (2.0 / 3.0, 0.666_666_666_666_666_6),
            (5.0 / 7.0, 0.714_285_714_285_714_3),
            (0.123_456_789_012_345_68, 0.123_456_789_012_345_7),
            (0.0, 0.0),
            (1.0, 1.0),
        ] {
            assert_eq!(
                prisma_float(value).to_bits(),
                f64::to_bits(stored),
                "{value}"
            );
        }
    }

    #[test]
    fn cuids_are_prisma_shaped_and_unique() {
        let now = epoch_millis();
        let ids: HashSet<String> = (0..10_000).map(|_| cuid(now)).collect();
        assert_eq!(ids.len(), 10_000);
        assert!(ids.iter().all(|id| is_cuid(id)));
    }

    #[tokio::test]
    async fn worker_snapshots_every_user_at_start() {
        let dir = tempfile::tempdir().unwrap();
        let db = fixture_copy(dir.path(), "worker.db").await;
        let worker = spawn(db.clone());
        let mut rows = 0;
        for _ in 0..200 {
            tokio::time::sleep(Duration::from_millis(10)).await;
            rows = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM analytics_snapshots")
                .fetch_one(db.pool())
                .await
                .unwrap();
            if rows == 4 {
                break;
            }
        }
        worker.abort();
        assert_eq!(rows, 4);
        db.close().await;
    }
}
