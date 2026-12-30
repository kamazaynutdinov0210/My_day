//! Rust side of `apps/desktop/src/backup-config.ts` (desktop main-process core, ADR-007; wired into
//! the Tauri core in wave 11, ADR-019).
//!
//! The logic is the gated port `rust/backup-config-rs/src/port.rs`, compiled in here as-is:
//! `load_backup_config` and `save_backup_config`, generic over `port::Effects`. This file gives
//! them the real `settings/backup-config.json` through the same Node-like file access as
//! `ai_config` (`read_like_node` / `write_like_node`): `existsSync` is `Path::exists`, a write
//! creates or truncates, and a failed write is Node's error on Windows (`ENOENT`, `EISDIR`,
//! `EPERM` incl. a hidden or system file, `EBUSY`, `ENOSPC`; otherwise `UNKNOWN` with the OS text).
//!
//! `saveBackupConfig` gets what `validateBackupConfig` in `main.ts` builds: a boolean, `'daily'`
//! or `'weekly'`, and any number. Not ported here: `validateBackupConfig` itself (wave 3,
//! `main.ts`).

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by the Tauri core's `backup:*` commands and the backup scheduler (wave 11)"
    )
)]

#[path = "../../../backup-config-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated port; its bridge-only scenario code is unused here"
)]
pub mod port;

use super::ai_config::{port::FsError as AiFsError, read_like_node, write_like_node};
use port::{BackupConfig, Effects, FsError};
use std::path::PathBuf;

/// The real `settings/backup-config.json`.
pub struct Live {
    file: PathBuf,
}

impl Live {
    /// Effects on `path.join(paths.settingsDir, 'backup-config.json')`.
    pub fn new(settings_dir: PathBuf) -> Self {
        Live {
            file: settings_dir.join("backup-config.json"),
        }
    }
}

fn convert(e: AiFsError) -> FsError {
    FsError {
        code: e.code,
        syscall: e.syscall,
        message: e.message,
    }
}

impl Effects for Live {
    fn exists(&self) -> bool {
        self.file.exists()
    }

    fn read(&self) -> Result<Vec<u8>, FsError> {
        read_like_node(&self.file).map_err(convert)
    }

    fn write(&self, bytes: &[u8]) -> Result<(), FsError> {
        write_like_node(&self.file, bytes).map_err(convert)
    }
}

/// `loadBackupConfig(paths)`.
pub(crate) fn load(live: &Live) -> BackupConfig {
    port::load_backup_config(live)
}

/// `saveBackupConfig(paths, config)`.
pub(crate) fn save(live: &Live, config: &BackupConfig) -> Result<BackupConfig, FsError> {
    port::save_backup_config(live, config)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn live_in(dir: &tempfile::TempDir) -> (Live, PathBuf) {
        let settings = dir.path().join("settings");
        (
            Live::new(settings.clone()),
            settings.join("backup-config.json"),
        )
    }

    #[test]
    fn save_then_load_matches_the_gated_scenario_run() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, file) = live_in(&dir);
        assert_eq!(load(&live), BackupConfig::default_config());
        std::fs::create_dir(file.parent().expect("parent")).expect("settings dir");
        let raw = BackupConfig {
            automatic_enabled: false,
            weekly: true,
            retention_count: 3.9,
        };
        let saved = save(&live, &raw).expect("saved");
        let scenario = json!({"config": {"automaticEnabled": false, "interval": "weekly", "retentionCount": 3.9}});
        let gated = port::save_backup_config_once(scenario.to_string()).expect("gated");
        assert_eq!(saved.to_value(), gated["result"]);
        let bytes = std::fs::read(&file).expect("file");
        use base64::Engine as _;
        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        assert_eq!(json!({ "base64": encoded }), gated["file"]);
        assert_eq!(load(&live), saved);
        for text in [
            r#"{"interval":"weekly","retentionCount":9999}"#,
            "not json",
            "\u{FEFF}{}",
            "null",
        ] {
            std::fs::write(&file, text).expect("tamper");
            let gated = port::load_backup_config_once(json!({"file": {"text": text}}).to_string())
                .expect("gated");
            assert_eq!(load(&live).to_value(), gated["result"], "{text}");
        }
    }

    #[test]
    fn write_failures_are_node_errors_with_the_path() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, file) = live_in(&dir);
        let shown = file.display().to_string();
        let err = save(&live, &BackupConfig::default_config()).expect_err("no settings dir");
        assert_eq!(
            err.message,
            format!("ENOENT: no such file or directory, open '{shown}'")
        );
        std::fs::create_dir_all(&file).expect("a folder in the file's place");
        let err = save(&live, &BackupConfig::default_config()).expect_err("a folder");
        assert_eq!(
            (err.code.as_str(), err.syscall.as_str()),
            ("EISDIR", "open")
        );
        assert_eq!(load(&live), BackupConfig::default_config());
    }
}
