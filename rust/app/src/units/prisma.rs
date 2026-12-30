//! Rust side of `apps/api/src/prisma/` (ADR-023).
//!
//! `PrismaService` (a `PrismaClient` plus SQLite PRAGMAs in `onModuleInit`) becomes `Db`, a SQLx
//! SQLite pool opened from `DATABASE_URL` with the connection settings the bundled original was
//! measured to use (Prisma 5.22). `urlWithUtcTimezone` is PostgreSQL-only and dropped (ADR-012).

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "shared by Rust handlers once routes are ported off the original"
    )
)]

use std::path::PathBuf;
use std::time::Duration;

use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};

/// `isSqliteDatabaseUrl` / `PrismaService.isSqlite`: a `file:` URL.
pub fn is_sqlite_url(url: &str) -> bool {
    url.starts_with("file:")
}

/// The database file of a `file:` URL as Prisma reads it: the text after `file:` up to an
/// optional `?…` query, used literally (Prisma does not percent-decode it).
pub fn sqlite_path(url: &str) -> Option<PathBuf> {
    let rest = url.strip_prefix("file:")?;
    let path = rest.split_once('?').map_or(rest, |(path, _query)| path);
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Prisma's SQLite pool size: 2 x logical CPUs + 1 (25 on a 12-thread machine).
fn pool_size() -> u32 {
    let cpus = std::thread::available_parallelism().map_or(1, std::num::NonZero::get);
    u32::try_from(cpus * 2 + 1).unwrap_or(u32::MAX)
}

/// Connection settings of every pooled connection. The original sets `synchronous = NORMAL`
/// on one connection only; the user chose it for all (ADR-023).
fn connect_options(path: PathBuf) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .foreign_keys(true)
        .busy_timeout(Duration::from_millis(5000))
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
}

/// `PrismaService`: the app's one database handle, cheap to clone.
#[derive(Clone, Debug)]
pub struct Db {
    pool: SqlitePool,
}

impl Db {
    /// Opens the pool from `DATABASE_URL`, as `PrismaService`'s constructor and `onModuleInit`.
    #[cfg_attr(
        test,
        expect(dead_code, reason = "reads process env; tests call `open` with a URL")
    )]
    pub async fn from_env() -> Result<Self, String> {
        let url =
            std::env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set".to_owned())?;
        Self::open(&url).await
    }

    pub async fn open(url: &str) -> Result<Self, String> {
        let path = sqlite_path(url)
            .ok_or_else(|| format!("DATABASE_URL must be a SQLite `file:` URL (ADR-012): {url}"))?;
        let pool = SqlitePoolOptions::new()
            .max_connections(pool_size())
            .connect_with(connect_options(path))
            .await
            .map_err(|e| format!("opening the SQLite database: {e}"))?;
        Ok(Self { pool })
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    /// `onModuleDestroy`: `$disconnect`.
    pub async fn close(&self) {
        self.pool.close().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/data/myday.db");

    #[test]
    fn reads_urls_like_prisma() {
        assert!(is_sqlite_url("file:C:/data/myday.db"));
        assert!(!is_sqlite_url("postgresql://localhost/db"));
        assert_eq!(
            sqlite_path("file:C:/data/my day.db"),
            Some(PathBuf::from("C:/data/my day.db"))
        );
        assert_eq!(
            sqlite_path("file:C:/a%20b/x.db?connection_limit=1"),
            Some(PathBuf::from("C:/a%20b/x.db"))
        );
        assert_eq!(sqlite_path("file:"), None);
        assert_eq!(sqlite_path("postgres://x"), None);
    }

    async fn pragma(db: &Db, name: &str) -> String {
        let mut conn = db.pool().acquire().await.unwrap();
        // pragma_busy_timeout names its one column `timeout`.
        let column = if name == "busy_timeout" {
            "timeout"
        } else {
            name
        };
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT CAST({column} AS TEXT) FROM pragma_{name}"
        )))
        .fetch_one(&mut *conn)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn opens_fixture_copy_with_prisma_settings() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("with space").join("myday.db");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::copy(FIXTURE, &file).unwrap();
        let db = Db::open(&format!("file:{}", file.display())).await.unwrap();

        assert_eq!(pragma(&db, "foreign_keys").await, "1");
        assert_eq!(pragma(&db, "busy_timeout").await, "5000");
        assert_eq!(pragma(&db, "journal_mode").await, "wal");
        assert_eq!(pragma(&db, "synchronous").await, "1");
        let (users,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert!(users > 0);
        db.close().await;
    }

    #[tokio::test]
    async fn creates_a_missing_file_and_rejects_non_sqlite() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("new.db");
        let db = Db::open(&format!("file:{}", file.display())).await.unwrap();
        db.close().await;
        assert!(file.exists());
        assert!(Db::open("postgresql://localhost/x").await.is_err());
    }
}
