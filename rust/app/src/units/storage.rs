//! Rust side of `apps/desktop/src/storage.ts` (desktop main-process core, ADR-007; wired into the
//! Tauri core in wave 11, ADR-019): `database-metadata.json`, the storage sizes the settings page
//! shows, and backups (create, list, verify, restore, prune automatic ones).
//!
//! The logic is the gated port `rust/storage-rs/src/port.rs`, compiled in here as-is. It works on
//! the real file system with Node's results and error texts, so backups and metadata written by
//! the Electron app and by this one stay interchangeable (ADR-007). This file gives it the real
//! clock (`Date.now()`), `randomBytes` from the OS generator (`ring::rand::SystemRandom`) and
//! `statfsSync` as libuv runs it on Windows: `GetDiskFreeSpaceW` on the data folder (retried on its
//! parent folder when Windows answers `ERROR_DIRECTORY`), with `bavail` and `bfree` both the free
//! clusters, `bsize` the cluster size and `blocks` the total clusters.
//!
//! Differences from the original:
//! - Paths are Rust strings: a data folder whose name is not valid UTF-16 (an unpaired surrogate)
//!   is not supported.
//! - `listBackups` sorts with ICU4X's root collation (CLDR 48, as Node 26 and Electron 45 ship);
//!   Electron's main process may use the UI locale instead of `en-US`, which changes the order of
//!   non-ASCII `createdAt` texts only.
//! - `JSON.stringify` with an indent throws `RangeError` from a nesting depth of 3884, Electron 45's
//!   limit (the recording ran on Node 26, whose limit is lower, and records only depths far from
//!   both).
//! - A thrown fs error has `code`, `syscall` and `message`, not Node's `errno` and `path`.
//! - `randomBytes` failing would throw in Node; the OS generator does not fail on supported
//!   Windows, so here it would panic. Off Windows `statfsSync` gives nothing (the UI shows "—").

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by the Tauri core's storage and backup commands and before migrations (wave 11)"
    )
)]

#[path = "../../../storage-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated port; its bridge-only scenario code is unused here"
)]
pub mod port;

use port::{BackupInfo, BackupOpts, Env, Js, Paths, Thrown};
use ring::rand::{SecureRandom, SystemRandom};
use std::time::{SystemTime, UNIX_EPOCH};

/// The real clock, OS random bytes and disk numbers.
pub struct Live {
    rng: SystemRandom,
}

impl Live {
    pub fn new() -> Live {
        Live {
            rng: SystemRandom::new(),
        }
    }
}

impl Env for Live {
    fn now(&self) -> f64 {
        match SystemTime::now().duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_millis() as f64,
            Err(e) => -(e.duration().as_millis() as f64),
        }
    }

    fn random(&self, n: usize) -> Vec<u8> {
        let mut bytes = vec![0; n];
        self.rng
            .fill(&mut bytes)
            .expect("the OS random generator does not fail on supported Windows");
        bytes
    }

    fn statfs(&self, path: &str) -> Option<[f64; 3]> {
        disk::free_space(path).or_else(|| {
            let parent = node_path::dirname(path);
            let parent = if parent.ends_with('\\') {
                parent
            } else {
                format!("{parent}\\")
            };
            disk::free_space(&parent)
        })
    }
}

#[cfg(windows)]
mod disk {
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceW;

    /// `[bavail, bsize, blocks]` of the volume holding `path`, as libuv's `uv_fs_statfs` reads it.
    pub(super) fn free_space(path: &str) -> Option<[f64; 3]> {
        let wide: Vec<u16> = path.encode_utf16().chain([0]).collect();
        let (mut per_cluster, mut sector, mut free, mut total) = (0u32, 0u32, 0u32, 0u32);
        // SAFETY: `wide` is a NUL-terminated UTF-16 string that outlives the call, and the four
        // out-pointers are valid, distinct `u32`s.
        let ok = unsafe {
            GetDiskFreeSpaceW(
                wide.as_ptr(),
                &mut per_cluster,
                &mut sector,
                &mut free,
                &mut total,
            )
        };
        let bsize = f64::from(per_cluster) * f64::from(sector);
        (ok != 0).then(|| [f64::from(free), bsize, f64::from(total)])
    }
}

#[cfg(not(windows))]
mod disk {
    pub(super) fn free_space(_: &str) -> Option<[f64; 3]> {
        None
    }
}

/// A thrown JS error as the IPC layer passes it on: `name: message`.
fn text(e: Thrown) -> String {
    format!("{}: {}", e.name, e.message)
}

/// `getStorageInfo(paths, appVersion)` as the JSON the renderer gets.
pub fn storage_info(root: &str, app_version: &str) -> Result<String, String> {
    let info = port::get_storage_info(&Paths::new(root), &port::units(app_version), &Live::new());
    port::json_stringify(&info.map_err(text)?, 0).map_err(text)
}

/// `createBackup(paths, opts)`: the new backup folder.
pub fn create_backup(
    root: &str,
    manual: bool,
    reason: &str,
    app_version: &str,
    has_api_key: bool,
) -> Result<String, String> {
    let opts = BackupOpts {
        manual,
        reason: port::units(reason),
        app_version: port::units(app_version),
        has_api_key,
    };
    port::create_backup(&Paths::new(root), &opts, &Live::new())
        .map(|(dir, _)| dir)
        .map_err(text)
}

/// `listBackups(paths)` as the JSON the renderer gets.
pub fn list_backups(root: &str) -> Result<String, String> {
    let list = port::list_backups(&Paths::new(root)).map_err(text)?;
    port::json_stringify(&Js::Arr(list.iter().map(BackupInfo::to_js).collect()), 0).map_err(text)
}

/// `resolveBackupPath(paths, id)` for a renderer-supplied backup id.
pub fn resolve_backup_path(root: &str, id: &str) -> Result<String, String> {
    port::resolve_backup_path(&Paths::new(root), &port::units(id))
        .map(|p| String::from_utf16_lossy(&p))
        .map_err(text)
}

/// `restoreFromBackupDir(paths, backupDir)`; callers stop the API and worker first.
pub fn restore(root: &str, backup_dir: &str) -> Result<(), String> {
    port::restore_from_backup_dir(&Paths::new(root), backup_dir, &Live::new()).map_err(text)
}

/// `pruneAutomaticBackups(paths, retentionCount)`: how many were removed.
pub fn prune_automatic_backups(root: &str, retention_count: f64) -> Result<f64, String> {
    port::prune_automatic_backups(&Paths::new(root), retention_count).map_err(text)
}

/// `verifySqliteFile(file)`.
pub fn verify_sqlite_file(file: &str) -> bool {
    port::verify_sqlite_file(file)
}

/// `dirSize(dir)`.
pub fn dir_size(dir: &str) -> Result<f64, String> {
    port::dir_size(dir).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::fs;

    fn sqlite(label: &str) -> Vec<u8> {
        let mut bytes = b"SQLite format 3\0".to_vec();
        bytes.extend(label.bytes());
        bytes.resize(140, b'x');
        bytes
    }

    fn data_root() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = dir.path().join("data").to_string_lossy().into_owned();
        fs::create_dir_all(format!("{root}\\database")).expect("database dir");
        (dir, root)
    }

    #[test]
    fn backup_list_restore_and_prune_round_trip() {
        let (_keep, root) = data_root();
        fs::write(format!("{root}\\database\\myday.db"), sqlite("one")).expect("db");
        fs::create_dir_all(format!("{root}\\attachments\\a")).expect("attachments");
        fs::write(format!("{root}\\attachments\\a\\x.txt"), "x").expect("attachment");

        let backup = create_backup(&root, false, "daily", "1.0", true).expect("backup");
        let manifest: Value = serde_json::from_slice(
            &fs::read(format!("{backup}\\manifest.json")).expect("manifest"),
        )
        .expect("manifest json");
        assert_eq!(manifest["kind"], "automatic");
        assert_eq!(manifest["databaseSizeBytes"], 140);
        assert_eq!(manifest["hasApiKey"], true);
        let meta: Value = serde_json::from_slice(
            &fs::read(format!("{root}\\database\\database-metadata.json")).expect("meta"),
        )
        .expect("meta json");
        assert_eq!(meta["lastBackupAt"], manifest["createdAt"]);

        let list: Value = serde_json::from_str(&list_backups(&root).expect("list")).expect("json");
        assert_eq!(list.as_array().map(Vec::len), Some(1));
        let id = list[0]["id"].as_str().expect("id");
        assert_eq!(resolve_backup_path(&root, id).expect("resolve"), backup);
        assert!(resolve_backup_path(&root, "..\\x").is_err());

        // A changed live database comes back from the backup; the attachment tree too.
        fs::write(format!("{root}\\database\\myday.db"), sqlite("two")).expect("db");
        fs::remove_dir_all(format!("{root}\\attachments")).expect("rm attachments");
        restore(&root, &backup).expect("restore");
        assert_eq!(
            fs::read(format!("{root}\\database\\myday.db")).expect("db"),
            sqlite("one")
        );
        assert!(fs::metadata(format!("{root}\\attachments\\a\\x.txt")).is_ok());
        assert!(verify_sqlite_file(&format!("{root}\\database\\myday.db")));
        assert!(dir_size(&root).expect("size") > 280.0);

        let info: Value =
            serde_json::from_str(&storage_info(&root, "1.0").expect("info")).expect("json");
        assert_eq!(info["databaseSizeBytes"], 140);
        assert!(info["diskTotalBytes"].as_f64().is_some_and(|t| t > 0.0));

        assert_eq!(prune_automatic_backups(&root, 1.0), Ok(0.0));
        assert_eq!(prune_automatic_backups(&root, 0.5), Ok(0.0));
        create_backup(&root, false, "daily", "1.0", false).expect("second backup");
        assert_eq!(prune_automatic_backups(&root, 1.0), Ok(1.0));
    }

    #[test]
    fn tampered_backups_are_refused_before_live_data_changes() {
        let (_keep, root) = data_root();
        fs::write(format!("{root}\\database\\myday.db"), sqlite("live")).expect("db");
        let backup = create_backup(&root, true, "manual", "1.0", false).expect("backup");
        fs::write(format!("{backup}\\database\\myday.db"), sqlite("evil")).expect("tamper");
        let err = restore(&root, &backup).expect_err("refused");
        assert!(err.contains("hash does not match the manifest"), "{err}");
        assert_eq!(
            fs::read(format!("{root}\\database\\myday.db")).expect("db"),
            sqlite("live")
        );
        assert_eq!(
            create_backup(&format!("{root}\\missing"), true, "r", "1", false),
            Err("Error: Database file not found; start the app once and try again.".into())
        );
    }
}
