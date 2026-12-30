//! Rust side of `apps/api/src/common/ownership.service.ts` (security parity gate #1).
//!
//! `OwnershipService` takes Prisma and is async, so it has no napi surface: its methods become
//! async functions on `Db` (ADR-023) that fail with the same 400 `BadRequestException` payload,
//! as an `HttpError` (ADR-021). Database failures become an unknown error (500), as a Prisma
//! client error does in the original's filter.
//!
//! SQL: the statements Prisma 5.22 logs on the desktop schema, with the same binds. Pinned by
//! `tests/ownership/prisma-ownership.json`, recorded by `tests/ownership/prisma-ownership.mjs`
//! from the real compiled class the desktop bundles, on a seeded fixture copy:
//! - `findFirst({ where: { id, userId }, select: { id: true } })` is
//!   `SELECT … WHERE (id = ? AND userId = ?) LIMIT ? OFFSET ?` bound `[id, userId, 1, 0]`
//!   (`project_members`: `projectId` first). Ids compare by SQLite's BINARY collation: case,
//!   trailing spaces and Unicode normalization all count; `%`/`_` are literal; an id with an
//!   embedded NUL matches only itself.
//! - `tag.count({ where: { userId, id: { in } } })` is one
//!   `SELECT COUNT(*) FROM (SELECT … IN (?,…)) LIMIT ? OFFSET ?) AS sub` bound
//!   `[userId, ...ids, -1, 0]`, never split: past SQLite's 250000 bind variables (249998 or more
//!   distinct ids) it fails with `too many SQL variables`, a 500. The API's 512 kb body limit
//!   keeps real lists under about 19000 ids. Ids are de-duplicated in first-seen order
//!   (`new Set`); an empty list runs no query.
//!   The SQLite that `SQLx` links allows only 32766 binds, so lists of more than 32763 distinct ids
//!   are counted here in disjoint chunks of that size, summed inside one read transaction: same
//!   outcome as Prisma's single statement at every size (pinned up to 250001 ids), different
//!   SQL only past 32763. Past Prisma's limit the port returns the same 500 without a query.
//!
//! Difference from the original: `assertOwned` runs `Promise.all` over the task, event and
//! project checks, so when several fail the error is whichever query finishes first. The probe
//! measured every failing check winning in both sequential and concurrent runs (with all three
//! failing, each won between about 18 % and 60 % of 1000 runs). Here the checks run in array
//! order and the first failure in that order wins:
//! always one of the original's possible answers, now deterministic. Like the original, every
//! check's query is sent (concurrently) even when one fails.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by Rust handlers once routes are ported off the original"
    )
)]

use axum::http::StatusCode;
use indexmap::IndexSet;
use serde_json::json;

use super::http_exception_filter::HttpError;
use super::prisma::Db;

const TASK_SQL: &str = "SELECT `main`.`tasks`.`id` FROM `main`.`tasks` WHERE (`main`.`tasks`.`id` = ? AND `main`.`tasks`.`userId` = ?) LIMIT ? OFFSET ?";
const EVENT_SQL: &str = "SELECT `main`.`calendar_events`.`id` FROM `main`.`calendar_events` WHERE (`main`.`calendar_events`.`id` = ? AND `main`.`calendar_events`.`userId` = ?) LIMIT ? OFFSET ?";
const PROJECT_SQL: &str = "SELECT `main`.`project_members`.`id` FROM `main`.`project_members` WHERE (`main`.`project_members`.`projectId` = ? AND `main`.`project_members`.`userId` = ?) LIMIT ? OFFSET ?";

const TASK_NOT_FOUND: &str = "Task not found";
const EVENT_NOT_FOUND: &str = "Calendar event not found";
const TAG_NOT_FOUND: &str = "Tag not found";
const PROJECT_NOT_FOUND: &str = "Project not found or access denied";

/// `new BadRequestException(message)`: status 400 and its `getResponse()`.
fn bad_request(message: &str) -> HttpError {
    HttpError::http(
        StatusCode::BAD_REQUEST,
        json!({ "message": message, "error": "Bad Request", "statusCode": 400 }),
    )
}

/// A Prisma client error reaching the filter: not an `HttpException`, no 4xx `status`, so 500.
fn db_error(e: &sqlx::Error) -> HttpError {
    HttpError::unknown(json!({ "name": "Error", "message": e.to_string() }))
}

/// `SELECT COUNT(*)` of `tag.count` for `n` ids.
fn count_tags_sql(n: usize) -> String {
    let marks = vec!["?"; n].join(",");
    format!(
        "SELECT COUNT(*) FROM (SELECT `main`.`tags`.`id` FROM `main`.`tags` WHERE (`main`.`tags`.`userId` = ? AND `main`.`tags`.`id` IN ({marks})) LIMIT ? OFFSET ?) AS `sub`"
    )
}

/// One `findFirst` check: its SQL, the id bound first, and the message when no row matches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Check<'a> {
    sql: &'static str,
    id: &'a str,
    message: &'static str,
}

/// `LIMIT` and `OFFSET` binds of `findFirst`.
const FIND_LIMIT_OFFSET: (i64, i64) = (1, 0);
/// `LIMIT` and `OFFSET` binds of `count` (no limit).
const COUNT_LIMIT_OFFSET: (i64, i64) = (-1, 0);

impl<'a> Check<'a> {
    /// The binds, in order: the checked id, `userId`, `LIMIT`, `OFFSET`.
    fn binds<'u>(self, user_id: &'u str) -> (&'a str, &'u str, i64, i64) {
        (self.id, user_id, FIND_LIMIT_OFFSET.0, FIND_LIMIT_OFFSET.1)
    }

    async fn run(self, db: &Db, user_id: &str) -> Result<(), HttpError> {
        let (id, user, limit, offset) = self.binds(user_id);
        let row = sqlx::query(self.sql)
            .bind(id)
            .bind(user)
            .bind(limit)
            .bind(offset)
            .fetch_optional(db.pool())
            .await
            .map_err(|e| db_error(&e))?;
        match row {
            Some(_) => Ok(()),
            None => Err(bad_request(self.message)),
        }
    }
}

fn task_check(task_id: &str) -> Check<'_> {
    Check {
        sql: TASK_SQL,
        id: task_id,
        message: TASK_NOT_FOUND,
    }
}

fn event_check(event_id: &str) -> Check<'_> {
    Check {
        sql: EVENT_SQL,
        id: event_id,
        message: EVENT_NOT_FOUND,
    }
}

fn project_check(project_id: &str) -> Check<'_> {
    Check {
        sql: PROJECT_SQL,
        id: project_id,
        message: PROJECT_NOT_FOUND,
    }
}

/// `assertOwnedTask`: the user owns the task.
pub async fn assert_owned_task(db: &Db, user_id: &str, task_id: &str) -> Result<(), HttpError> {
    task_check(task_id).run(db, user_id).await
}

/// `assertOwnedEvent`: the user owns the calendar event.
pub async fn assert_owned_event(db: &Db, user_id: &str, event_id: &str) -> Result<(), HttpError> {
    event_check(event_id).run(db, user_id).await
}

/// `assertProjectMembership`: the user has a `project_members` row for the project (owning the
/// project without a member row is not enough).
pub async fn assert_project_membership(
    db: &Db,
    user_id: &str,
    project_id: &str,
) -> Result<(), HttpError> {
    project_check(project_id).run(db, user_id).await
}

/// `[...new Set(tagIds)]`: first-seen order, exact string equality.
fn unique_tags<S: AsRef<str>>(tag_ids: &[S]) -> IndexSet<&str> {
    tag_ids.iter().map(AsRef::as_ref).collect()
}

/// Binds of the count statement besides the ids: `userId`, `LIMIT -1`, `OFFSET 0`.
const COUNT_EXTRA_BINDS: usize = 3;
/// `SQLITE_MAX_VARIABLE_NUMBER` of the SQLite Prisma 5.22 bundles (measured: 250000 binds pass,
/// 250001 fail).
const PRISMA_MAX_VARIABLES: usize = 250_000;
/// `SQLITE_MAX_VARIABLE_NUMBER` of the SQLite `SQLx` bundles (SQLite's default, 32766).
const SQLX_MAX_VARIABLES: usize = 32_766;
/// Most ids one count statement can carry here.
const COUNT_CHUNK: usize = SQLX_MAX_VARIABLES - COUNT_EXTRA_BINDS;

/// Prisma's `tag.count` statement over `ids`.
async fn count_tags<'c, E>(executor: E, user_id: &str, ids: &[&str]) -> Result<i64, HttpError>
where
    E: sqlx::Executor<'c, Database = sqlx::Sqlite>,
{
    let sql = count_tags_sql(ids.len());
    // AUDITED: `sql` is a constant plus `?` placeholders; every id is a bind.
    let mut query = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql)).bind(user_id);
    for id in ids {
        query = query.bind(*id);
    }
    query
        .bind(COUNT_LIMIT_OFFSET.0)
        .bind(COUNT_LIMIT_OFFSET.1)
        .fetch_one(executor)
        .await
        .map_err(|e| db_error(&e))
}

/// `assertOwnedTags`: every distinct tag id is one of the user's tags.
pub async fn assert_owned_tags<S: AsRef<str>>(
    db: &Db,
    user_id: &str,
    tag_ids: &[S],
) -> Result<(), HttpError> {
    let unique: Vec<&str> = unique_tags(tag_ids).into_iter().collect();
    if unique.is_empty() {
        return Ok(());
    }
    if unique.len() + COUNT_EXTRA_BINDS > PRISMA_MAX_VARIABLES {
        // Prisma sends the statement and SQLite refuses it.
        return Err(HttpError::unknown(
            json!({ "name": "Error", "message": "too many SQL variables" }),
        ));
    }
    let mut count = 0_i64;
    if unique.len() <= COUNT_CHUNK {
        count = count_tags(db.pool(), user_id, &unique).await?;
    } else {
        // Over `SQLx`'s variable limit: disjoint chunks summed, in one read transaction so the
        // total is one snapshot like Prisma's single statement.
        let mut tx = db.pool().begin().await.map_err(|e| db_error(&e))?;
        for chunk in unique.chunks(COUNT_CHUNK) {
            count += count_tags(&mut *tx, user_id, chunk).await?;
        }
        tx.commit().await.map_err(|e| db_error(&e))?;
    }
    if usize::try_from(count).ok() == Some(unique.len()) {
        Ok(())
    } else {
        Err(bad_request(TAG_NOT_FOUND))
    }
}

/// The ids `assertOwned` takes (its `ids` object). A missing or empty id (falsy in JS) skips its check.
#[derive(Debug, Clone, Copy, Default)]
pub struct OwnedIds<'a> {
    pub task_id: Option<&'a str>,
    pub event_id: Option<&'a str>,
    pub project_id: Option<&'a str>,
}

/// The checks `assertOwned` runs, in its array order.
fn owned_checks<'a>(ids: &OwnedIds<'a>) -> Vec<Check<'a>> {
    let present = |id: Option<&'a str>| id.filter(|s| !s.is_empty());
    [
        present(ids.task_id).map(task_check),
        present(ids.event_id).map(event_check),
        present(ids.project_id).map(project_check),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// `assertOwned`: task, event and project checks; the first failing one in that order wins (see
/// the module notes on `Promise.all`).
pub async fn assert_owned(db: &Db, user_id: &str, ids: &OwnedIds<'_>) -> Result<(), HttpError> {
    let runs = owned_checks(ids).into_iter().map(|c| c.run(db, user_id));
    futures::future::join_all(runs).await.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::response::IntoResponse;
    use serde_json::Value;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/data/myday.db");
    const GOLDEN: &str = include_str!("../../tests/ownership/prisma-ownership.json");

    const U1: &str = "clh000000000000000000001";
    const U2: &str = "clh000000000000000000002";
    const T1: &str = "clh000000000000000000201";
    const T4: &str = "clh000000000000000000204";
    const E1: &str = "clh000000000000000000701";
    const P1: &str = "clh000000000000000000101";
    const P3: &str = "clh000000000000000000103";
    const G1: &str = "clh000000000000000000301";
    const G2: &str = "clh000000000000000000302";
    const G3: &str = "clh000000000000000000303";

    fn golden() -> Value {
        serde_json::from_str(GOLDEN).unwrap()
    }

    async fn fixture_copy() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("myday.db");
        std::fs::copy(FIXTURE, &file).unwrap();
        let db = Db::open(&format!("file:{}", file.display())).await.unwrap();
        (dir, db)
    }

    fn bulk(i: u64) -> String {
        format!("bulk-{i:06}")
    }

    /// The probe's seed: odd ids as a task, event, tag, project and membership of U1, and
    /// `bulk` U1 tags.
    async fn seeded(golden: &Value) -> (tempfile::TempDir, Db) {
        let (dir, db) = fixture_copy().await;
        let now = 1_798_000_000_000_i64;
        let mut tx = db.pool().begin().await.unwrap();
        for (i, id) in golden["oddIds"].as_array().unwrap().iter().enumerate() {
            let id = id.as_str().unwrap();
            let name = format!("odd {i}");
            // ?1 id, ?2 U1, ?3 name, ?4 now.
            for sql in [
                "INSERT INTO tasks (id, userId, title, updatedAt) VALUES (?1, ?2, ?3, ?4)",
                "INSERT INTO calendar_events (id, userId, title, startAt, endAt, updatedAt) \
                 VALUES (?1, ?2, ?3, ?4, ?4, ?4)",
                // `tags` has no time column; `?4 IS NOT NULL` only consumes the shared bind.
                "INSERT INTO tags (id, userId, name) SELECT ?1, ?2, ?3 WHERE ?4 IS NOT NULL",
                "INSERT INTO projects (id, ownerId, name, updatedAt) VALUES (?1, ?2, ?3, ?4)",
            ] {
                sqlx::query(sql)
                    .bind(id)
                    .bind(U1)
                    .bind(&name)
                    .bind(now)
                    .execute(&mut *tx)
                    .await
                    .unwrap();
            }
            sqlx::query("INSERT INTO project_members (id, projectId, userId) VALUES (?, ?, ?)")
                .bind(format!("member-odd-{i}"))
                .bind(id)
                .bind(U1)
                .execute(&mut *tx)
                .await
                .unwrap();
        }
        sqlx::query(
            "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?) \
             INSERT INTO tags (id, userId, name) \
             SELECT printf('bulk-%06d', i), ?, printf('bulk-%06d', i) FROM n",
        )
        .bind(golden["bulk"].as_i64().unwrap())
        .bind(U1)
        .execute(&mut *tx)
        .await
        .unwrap();
        tx.commit().await.unwrap();
        (dir, db)
    }

    /// The probe's `tagList`: `head`, `owned` bulk ids each `repeat` times, `tail`.
    fn tag_list(arg: &Value) -> Vec<String> {
        let Some(spec) = arg.get("list") else {
            return arg
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect();
        };
        let strings = |key: &str| -> Vec<String> {
            spec.get(key).map_or_else(Vec::new, |v| {
                v.as_array()
                    .unwrap()
                    .iter()
                    .map(|s| s.as_str().unwrap().to_owned())
                    .collect()
            })
        };
        let owned = spec.get("owned").and_then(Value::as_u64).unwrap_or(0);
        let repeat = spec.get("repeat").and_then(Value::as_u64).unwrap_or(1);
        let mut out = strings("head");
        for i in 0..owned {
            for _ in 0..repeat {
                out.push(bulk(i));
            }
        }
        out.extend(strings("tail"));
        out
    }

    fn str_arg(v: &Value) -> &str {
        v.as_str().unwrap()
    }

    fn owned_ids(v: &Value) -> OwnedIds<'_> {
        OwnedIds {
            task_id: v.get("taskId").map(str_arg),
            event_id: v.get("eventId").map(str_arg),
            project_id: v.get("projectId").map(str_arg),
        }
    }

    async fn call(db: &Db, method: &str, args: &[Value]) -> Result<(), HttpError> {
        let user = str_arg(&args[0]);
        match method {
            "assertOwnedTask" => assert_owned_task(db, user, str_arg(&args[1])).await,
            "assertOwnedEvent" => assert_owned_event(db, user, str_arg(&args[1])).await,
            "assertProjectMembership" => {
                assert_project_membership(db, user, str_arg(&args[1])).await
            }
            "assertOwnedTags" => assert_owned_tags(db, user, &tag_list(&args[1])).await,
            "assertOwned" => assert_owned(db, user, &owned_ids(&args[1])).await,
            other => panic!("unknown method {other}"),
        }
    }

    /// The outcome in the golden's shape; an unknown error keeps only that it is unknown.
    fn outcome(result: &Result<(), HttpError>) -> Value {
        match result {
            Ok(()) => json!({ "ok": true }),
            Err(HttpError::Http { status, payload }) => {
                json!({ "status": status.as_u16(), "response": payload })
            }
            Err(HttpError::Unknown(_)) => json!({ "unknown": true }),
        }
    }

    fn golden_outcome(case: &Value) -> Value {
        let o = &case["outcome"];
        if o.get("unknown").is_some() {
            json!({ "unknown": true })
        } else {
            o.clone()
        }
    }

    /// The probe's `shape`: an `IN (?,…)` list collapsed to `IN (?×n)`.
    fn shaped(sql: &str) -> String {
        let Some(start) = sql.find("IN (?") else {
            return sql.to_owned();
        };
        let end = start + sql[start..].find(')').unwrap();
        let n = sql[start..end].matches('?').count();
        format!("{}IN (?×{n}){}", &sql[..start], &sql[end + 1..])
    }

    /// The queries the port sends for a case, as the probe logs them.
    fn port_queries(method: &str, args: &[Value]) -> Vec<Value> {
        let user = str_arg(&args[0]);
        let find = |c: Check<'_>| {
            let (id, user, limit, offset) = c.binds(user);
            json!({ "sql": c.sql, "params": [id, user, limit, offset] })
        };
        match method {
            "assertOwnedTask" => vec![find(task_check(str_arg(&args[1])))],
            "assertOwnedEvent" => vec![find(event_check(str_arg(&args[1])))],
            "assertProjectMembership" => vec![find(project_check(str_arg(&args[1])))],
            "assertOwned" => owned_checks(&owned_ids(&args[1]))
                .into_iter()
                .map(find)
                .collect(),
            "assertOwnedTags" => {
                let list = tag_list(&args[1]);
                let unique = unique_tags(&list);
                if unique.is_empty() || unique.len() > COUNT_CHUNK {
                    // Over `SQLx`'s limit the port sends chunks (or nothing past Prisma's).
                    return vec![];
                }
                let sql = shaped(&count_tags_sql(unique.len()));
                let mut params: Vec<Value> = vec![json!(user)];
                params.extend(unique.iter().map(|s| json!(s)));
                params.extend([json!(COUNT_LIMIT_OFFSET.0), json!(COUNT_LIMIT_OFFSET.1)]);
                if params.len() <= 8 {
                    vec![json!({ "sql": sql, "params": params })]
                } else {
                    let n = params.len();
                    vec![json!({
                        "sql": sql,
                        "paramCount": n,
                        "head": params[..2],
                        "tail": params[n - 2..],
                    })]
                }
            }
            other => panic!("unknown method {other}"),
        }
    }

    fn sorted(mut queries: Vec<Value>) -> Vec<Value> {
        queries.sort_by_key(Value::to_string);
        queries
    }

    #[test]
    fn sql_and_binds_are_what_prisma_sends() {
        let golden = golden();
        assert_eq!(golden["prisma"], "5.22.0");
        for case in golden["cases"].as_array().unwrap() {
            let name = case["name"].as_str().unwrap();
            let method = case["method"].as_str().unwrap();
            let args = case["args"].as_array().unwrap();
            let logged = case["queries"].as_array().unwrap().clone();
            let ours = port_queries(method, args);
            if method == "assertOwnedTags" && ours.is_empty() && !logged.is_empty() {
                // Chunked here; Prisma sends one statement with every id.
                let n = unique_tags(&tag_list(&args[1])).len();
                assert!(n > COUNT_CHUNK, "{name}");
                assert_eq!(logged.len(), 1, "{name}");
                assert_eq!(logged[0]["paramCount"], n + COUNT_EXTRA_BINDS, "{name}");
                assert_eq!(logged[0]["sql"], shaped(&count_tags_sql(n)), "{name}");
            } else {
                assert_eq!(sorted(ours), sorted(logged), "{name}");
            }
        }
    }

    #[tokio::test]
    async fn outcomes_match_the_prisma_golden() {
        let golden = golden();
        let (_dir, db) = seeded(&golden).await;
        let cases = golden["cases"].as_array().unwrap();
        assert!(cases.len() >= 70);
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let args = case["args"].as_array().unwrap();
            let result = call(&db, case["method"].as_str().unwrap(), args).await;
            assert_eq!(outcome(&result), golden_outcome(case), "{name}");
        }
        db.close().await;
    }

    #[tokio::test]
    async fn several_failures_give_one_answer_the_original_gives() {
        let golden = golden();
        let (_dir, db) = fixture_copy().await;
        for race in golden["races"].as_array().unwrap() {
            let name = race["name"].as_str().unwrap();
            let ids = owned_ids(&race["ids"]);
            let user = str_arg(&race["userId"]);
            let first = assert_owned(&db, user, &ids).await;
            let Err(HttpError::Http { payload, .. }) = &first else {
                panic!("{name}: {first:?}");
            };
            let message = payload["message"].as_str().unwrap();
            // The original lets any failing check win; the port picks the first in array order.
            let expected = owned_checks(&ids)[0].message;
            assert_eq!(message, expected, "{name}");
            for runs in ["sequential", "concurrent"] {
                let tally = race[runs].as_object().unwrap();
                assert!(tally.contains_key(message), "{name} {runs}: {tally:?}");
                assert!(tally.len() > 1, "{name} {runs}: original was deterministic");
            }
            for _ in 0..20 {
                let again = assert_owned(&db, user, &ids).await;
                assert_eq!(outcome(&again), outcome(&first), "{name}");
            }
        }
        db.close().await;
    }

    #[tokio::test]
    async fn bad_request_response_is_the_filters_400() {
        let (_dir, db) = fixture_copy().await;
        let cases = [
            (assert_owned_task(&db, U1, T4).await, "Task not found"),
            (
                assert_owned_event(&db, U2, E1).await,
                "Calendar event not found",
            ),
            (assert_owned_tags(&db, U1, &[G3]).await, "Tag not found"),
            (
                assert_project_membership(&db, U1, P3).await,
                "Project not found or access denied",
            ),
        ];
        for (result, message) in cases {
            let response = result.unwrap_err().into_response();
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
            let body: Value =
                serde_json::from_slice(&to_bytes(response.into_body(), usize::MAX).await.unwrap())
                    .unwrap();
            assert_eq!(
                body,
                json!({ "success": false, "error": { "code": "VALIDATION_ERROR", "message": message } })
            );
        }
        db.close().await;
    }

    #[tokio::test]
    async fn database_failure_is_a_500() {
        let (_dir, db) = fixture_copy().await;
        sqlx::query("DROP TABLE tags")
            .execute(db.pool())
            .await
            .unwrap();
        let error = assert_owned_tags(&db, U1, &[G1]).await.unwrap_err();
        assert!(matches!(error, HttpError::Unknown(_)), "{error:?}");
        assert_eq!(
            error.into_response().status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
        db.close().await;
    }

    // `ownership.service.spec.ts`, on the fixture instead of mocks.
    #[tokio::test]
    async fn spec_cases() {
        let (_dir, db) = fixture_copy().await;
        let rejects = |r: Result<(), HttpError>| matches!(r, Err(HttpError::Http { status, .. }) if status == StatusCode::BAD_REQUEST);
        // assertOwnedTask
        assert!(assert_owned_task(&db, U1, T1).await.is_ok());
        assert!(rejects(
            assert_owned_task(&db, U1, "someone-elses-task").await
        ));
        // assertOwnedEvent
        assert!(assert_owned_event(&db, U1, E1).await.is_ok());
        assert!(rejects(
            assert_owned_event(&db, U1, "someone-elses-event").await
        ));
        // assertProjectMembership
        assert!(assert_project_membership(&db, U1, P1).await.is_ok());
        assert!(rejects(
            assert_project_membership(&db, U1, "someone-elses-project").await
        ));
        // assertOwnedTags
        assert!(assert_owned_tags(&db, U1, &[G1, G2]).await.is_ok());
        assert!(rejects(assert_owned_tags(&db, U1, &[G1, G3]).await));
        // assertOwned
        let foreign = OwnedIds {
            task_id: Some("someone-elses-task"),
            ..OwnedIds::default()
        };
        assert!(rejects(assert_owned(&db, U1, &foreign).await));
        let all = OwnedIds {
            task_id: Some(T1),
            event_id: Some(E1),
            project_id: Some(P1),
        };
        assert!(assert_owned(&db, U1, &all).await.is_ok());
        db.close().await;
    }

    /// `SQLX_MAX_VARIABLES` is the limit of the SQLite that `SQLx` links: one more bind fails.
    #[tokio::test]
    async fn sqlx_variable_limit() {
        let (_dir, db) = fixture_copy().await;
        let select = |n: usize| format!("SELECT count(*) WHERE 1 IN ({})", vec!["?"; n].join(","));
        for (n, ok) in [(SQLX_MAX_VARIABLES, true), (SQLX_MAX_VARIABLES + 1, false)] {
            let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(select(n)));
            for _ in 0..n {
                q = q.bind(1_i64);
            }
            let result = q.fetch_one(db.pool()).await;
            assert_eq!(result.is_ok(), ok, "{n}: {result:?}");
            if let Err(e) = result {
                assert!(e.to_string().contains("too many SQL variables"), "{e}");
            }
        }
        db.close().await;
    }

    #[test]
    fn empty_ids_skip_their_check() {
        let ids = OwnedIds {
            task_id: Some(""),
            event_id: None,
            project_id: Some(P1),
        };
        assert_eq!(owned_checks(&ids), vec![project_check(P1)]);
        assert!(owned_checks(&OwnedIds::default()).is_empty());
    }
}
