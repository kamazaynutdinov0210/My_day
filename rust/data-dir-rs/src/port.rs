//! The Rust port of `apps/desktop/src/data-dir.ts`.
//!
//! Paths use `node_path` (`rust/node-path`, ADR-025): Node's `path.win32`, as the desktop app runs
//! on Windows. Only `dataPaths` crosses the recording bridge; the other exports read the
//! environment or write files, so they are proven by the temp-folder tests at the bottom (user
//! decision 2026-12-22).

#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "env and file exports are used by the Tauri app once desktop is wired"
    )
)]

use std::path::Path;

use node_path::{dirname, is_absolute, join};

/// `env.NAME` lookups. `process.env` is case-insensitive on Windows: pass
/// `|k| std::env::var_os(k).map(|v| v.to_string_lossy().into_owned())` for it.
pub(crate) type Env<'a> = &'a dyn Fn(&str) -> Option<String>;

/// `DATA_SUBDIRS`, in order.
pub(crate) const DATA_SUBDIRS: [&str; 25] = [
    "database",
    "backups/automatic",
    "backups/manual",
    "exports/tasks",
    "exports/projects",
    "exports/calendar",
    "exports/notes",
    "exports/analytics",
    "exports/full-backups",
    "analytics/daily",
    "analytics/weekly",
    "analytics/monthly",
    "analytics/productivity",
    "analytics/habits",
    "analytics/time-tracking",
    "analytics/reports",
    "attachments/notes",
    "attachments/tasks",
    "attachments/projects",
    "ai/conversation-history",
    "ai/generated-reports",
    "logs/application",
    "logs/errors",
    "cache",
    "settings",
];

/// `path.resolve(p)`.
fn resolve(p: &str) -> String {
    node_path::resolve(&[p])
}

/// `os.homedir()`: libuv takes `USERPROFILE` when set (even empty), else the profile folder.
fn homedir() -> String {
    std::env::var_os("USERPROFILE")
        .map(std::path::PathBuf::from)
        .or_else(std::env::home_dir)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// `String.prototype.trim`: JS WhiteSpace and LineTerminator (U+FEFF yes, U+0085 no).
fn js_trim(v: &str) -> &str {
    let ws = |c: char| {
        matches!(
            c,
            '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
                ..='\u{200a}'
                    | '\u{2028}'
                    | '\u{2029}'
                    | '\u{202f}'
                    | '\u{205f}'
                    | '\u{3000}'
                    | '\u{feff}'
        )
    };
    v.trim_matches(ws)
}

/// Node's message for a failed `fs` call: `Error: CODE: description, syscall 'path'`.
fn fs_error(e: &std::io::Error, syscall: &str, path: &str) -> String {
    // libuv's uv_translate_sys_error for the Windows errors these calls can hit.
    let (code, text) = match e.raw_os_error() {
        Some(2 | 3 | 123 | 161) => ("ENOENT", "no such file or directory"),
        Some(5) => ("EPERM", "operation not permitted"),
        Some(80 | 183) => ("EEXIST", "file already exists"),
        Some(267) => ("ENOTDIR", "not a directory"),
        Some(32 | 33) => ("EBUSY", "resource busy or locked"),
        Some(39 | 112) => ("ENOSPC", "no space left on device"),
        Some(19) => ("EROFS", "read-only file system"),
        Some(4) => ("EMFILE", "too many open files"),
        Some(206) => ("ENAMETOOLONG", "name too long"),
        _ => ("UNKNOWN", "unknown error"),
    };
    format!("Error: {code}: {text}, {syscall} '{path}'")
}

fn mkdir_recursive(dir: &str) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| {
        // libuv reports a file in the way of a parent as ENOTDIR; only the target itself is EEXIST.
        if e.raw_os_error() == Some(183) && !Path::new(dir).exists() {
            format!("Error: ENOTDIR: not a directory, mkdir '{dir}'")
        } else {
            fs_error(&e, "mkdir", dir)
        }
    })
}

fn write_utf8(file: &str, text: &str) -> Result<(), String> {
    std::fs::write(file, text).map_err(|e| {
        // libuv turns access-denied on a directory into EISDIR.
        if e.raw_os_error() == Some(5) && Path::new(file).is_dir() {
            format!("Error: EISDIR: illegal operation on a directory, open '{file}'")
        } else {
            fs_error(&e, "open", file)
        }
    })
}

pub(crate) fn local_app_data_dir(env: Env) -> String {
    match env("LOCALAPPDATA") {
        Some(v) if !v.is_empty() => v,
        _ => join(&[&homedir(), "AppData", "Local"]),
    }
}

pub(crate) fn default_data_dir(env: Env) -> String {
    join(&[&local_app_data_dir(env), "MyDay", "Data"])
}

/// Pointer file that remembers a user-chosen (non-default) data location.
pub(crate) fn data_location_pointer_file(env: Env) -> String {
    join(&[&local_app_data_dir(env), "MyDay", "data-location.json"])
}

/// `readPointer`: any read or parse failure, a non-string or a relative `dataDir` gives `None`.
fn read_pointer(pointer_file: &str) -> Option<String> {
    if !Path::new(pointer_file).exists() {
        return None;
    }
    let bytes = std::fs::read(pointer_file).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    // As JSON.parse: no depth limit, any number size; then `parsed.dataDir`, last key wins.
    let mut de = serde_json::Deserializer::from_str(&text);
    de.disable_recursion_limit();
    let found = serde::Deserialize::deserialize(serde_stacker::Deserializer::new(&mut de)).ok();
    de.end().ok()?;
    match found? {
        Pointer(Some(dir)) if is_absolute(&dir) => Some(dir),
        _ => None,
    }
}

/// The `dataDir` of a pointer file's root object (any other root fails, as `parsed.dataDir` gives
/// no string there).
struct Pointer(Option<String>);

impl<'de> serde::Deserialize<'de> for Pointer {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Root;
        impl<'de> serde::de::Visitor<'de> for Root {
            type Value = Pointer;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("JSON")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<Pointer, A::Error> {
                let mut dir = None;
                while let Some(key) = map.next_key::<std::borrow::Cow<str>>()? {
                    if key == "dataDir" {
                        dir = map.next_value::<StrOrOther>()?.0;
                    } else {
                        map.next_value::<serde::de::IgnoredAny>()?;
                    }
                }
                Ok(Pointer(dir))
            }
        }
        d.deserialize_any(Root)
    }
}

/// A JSON value kept only when it is a string.
struct StrOrOther(Option<String>);

impl<'de> serde::Deserialize<'de> for StrOrOther {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> serde::de::Visitor<'de> for V {
            type Value = StrOrOther;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("JSON")
            }
            fn visit_str<E>(self, s: &str) -> Result<StrOrOther, E> {
                Ok(StrOrOther(Some(s.to_string())))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<StrOrOther, A::Error> {
                while map
                    .next_entry::<serde::de::IgnoredAny, serde::de::IgnoredAny>()?
                    .is_some()
                {}
                Ok(StrOrOther(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<StrOrOther, A::Error> {
                while seq.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                Ok(StrOrOther(None))
            }
            fn visit_bool<E>(self, _: bool) -> Result<StrOrOther, E> {
                Ok(StrOrOther(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<StrOrOther, E> {
                Ok(StrOrOther(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<StrOrOther, E> {
                Ok(StrOrOther(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<StrOrOther, E> {
                Ok(StrOrOther(None))
            }
            fn visit_unit<E>(self) -> Result<StrOrOther, E> {
                Ok(StrOrOther(None))
            }
        }
        d.deserialize_any(V)
    }
}

pub(crate) fn resolve_data_dir(env: Env) -> String {
    if let Some(over) = env("MYDAY_DATA_DIR") {
        let over = js_trim(&over);
        if !over.is_empty() {
            return resolve(over);
        }
    }
    read_pointer(&data_location_pointer_file(env)).unwrap_or_else(|| default_data_dir(env))
}

pub(crate) fn remember_data_dir(data_dir: &str, env: Env) -> Result<(), String> {
    let pointer_file = data_location_pointer_file(env);
    mkdir_recursive(&dirname(&pointer_file))?;
    let body = serde_json::json!({ "dataDir": resolve(data_dir) });
    let text = serde_json::to_string_pretty(&body).map_err(|e| e.to_string())?;
    write_utf8(&pointer_file, &format!("{text}\n"))
}

/// `DataPaths`, keys in the original's order.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DataPaths {
    pub root: String,
    pub database_dir: String,
    pub database_file: String,
    pub database_metadata_file: String,
    pub backups_dir: String,
    pub manual_backups_dir: String,
    pub automatic_backups_dir: String,
    pub attachments_dir: String,
    pub settings_dir: String,
    pub secure_config_file: String,
    pub ai_config_file: String,
    pub logs_dir: String,
    pub cache_dir: String,
}

fn paths(root: String) -> DataPaths {
    let database_dir = join(&[&root, DATA_SUBDIRS[0]]);
    let backups_dir = join(&[&root, "backups"]);
    let settings_dir = join(&[&root, DATA_SUBDIRS[24]]);
    DataPaths {
        database_file: join(&[&database_dir, "myday.db"]),
        database_metadata_file: join(&[&database_dir, "database-metadata.json"]),
        manual_backups_dir: join(&[&backups_dir, "manual"]),
        automatic_backups_dir: join(&[&backups_dir, "automatic"]),
        attachments_dir: join(&[&root, "attachments"]),
        secure_config_file: join(&[&settings_dir, "secure-config.json"]),
        ai_config_file: join(&[&settings_dir, "ai-config.json"]),
        logs_dir: join(&[&root, "logs"]),
        cache_dir: join(&[&root, DATA_SUBDIRS[23]]),
        root,
        database_dir,
        backups_dir,
        settings_dir,
    }
}

/// Port of `dataPaths` (`apps/desktop/src/data-dir.ts:95`).
pub fn data_paths(root: String) -> Result<serde_json::Value, String> {
    serde_json::to_value(paths(root)).map_err(|e| e.to_string())
}

/// `new Date().toISOString()` for now.
fn now_iso() -> String {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64);
    let (days, rem) = (ms.div_euclid(86_400_000), ms.rem_euclid(86_400_000));
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let (h, m, sec, milli) = (
        rem / 3_600_000,
        rem / 60_000 % 60,
        rem / 1000 % 60,
        rem % 1000,
    );
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{sec:02}.{milli:03}Z")
}

/// `ensureDataDir`: create the folder skeleton (idempotent) and the metadata file once.
pub(crate) fn ensure_data_dir(root: &str, app_version: &str) -> Result<DataPaths, String> {
    let paths = paths(root.to_string());
    for sub in DATA_SUBDIRS {
        mkdir_recursive(&join(&[root, sub]))?;
    }
    if !Path::new(&paths.database_metadata_file).exists() {
        let metadata = serde_json::json!({
            "appVersion": app_version,
            "database": "sqlite",
            "schemaVersion": "20261213000000_init",
            "createdAt": now_iso(),
            "lastIntegrityCheckAt": null,
            "lastBackupAt": null,
        });
        let text = serde_json::to_string_pretty(&metadata).map_err(|e| e.to_string())?;
        write_utf8(&paths.database_metadata_file, &format!("{text}\n"))?;
    }
    Ok(paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::path::PathBuf;

    fn temp_root(tag: &str) -> String {
        let n = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir: PathBuf = std::env::temp_dir().join(format!("myday-rs-test-{tag}-{n}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir.to_string_lossy().into_owned()
    }

    fn env_of(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn trim_is_js_trim() {
        assert_eq!(js_trim("\u{feff} a \u{3000}"), "a");
        assert_eq!(js_trim("\u{85}a"), "\u{85}a");
    }

    #[test]
    fn defaults_to_localappdata_myday_data() {
        let local = temp_root("local");
        let env = env_of(&[("LOCALAPPDATA", &local)]);
        let get = |k: &str| env.get(k).cloned();
        assert_eq!(default_data_dir(&get), join(&[&local, "MyDay", "Data"]));
        assert_eq!(resolve_data_dir(&get), join(&[&local, "MyDay", "Data"]));
        let empty = |_: &str| Some(String::new());
        assert_eq!(
            local_app_data_dir(&empty),
            join(&[&homedir(), "AppData", "Local"])
        );
    }

    #[test]
    fn honours_myday_data_dir_override() {
        let local = temp_root("local");
        let chosen = temp_root("chosen");
        let padded = format!(" {chosen} ");
        let env = env_of(&[("LOCALAPPDATA", &local), ("MYDAY_DATA_DIR", &padded)]);
        assert_eq!(
            resolve_data_dir(&|k: &str| env.get(k).cloned()),
            resolve(&chosen)
        );
        let blank = env_of(&[("LOCALAPPDATA", &local), ("MYDAY_DATA_DIR", " \t")]);
        let get = |k: &str| blank.get(k).cloned();
        assert_eq!(resolve_data_dir(&get), default_data_dir(&get));
    }

    #[test]
    fn uses_pointer_and_ignores_corrupt_or_relative_or_null() {
        let local = temp_root("local");
        let chosen = temp_root("chosen");
        let env = env_of(&[("LOCALAPPDATA", &local)]);
        let get = |k: &str| env.get(k).cloned();
        remember_data_dir(&chosen, &get).unwrap();
        let pointer = data_location_pointer_file(&get);
        let written = std::fs::read_to_string(&pointer).unwrap();
        let expected = format!(
            "{{\n  \"dataDir\": {}\n}}\n",
            serde_json::to_string(&resolve(&chosen)).unwrap()
        );
        assert_eq!(written, expected);
        assert_eq!(resolve_data_dir(&get), resolve(&chosen));
        // JSON.parse has no depth limit, takes 1e999 and lone surrogates elsewhere, last key wins.
        let good = serde_json::to_string(&resolve(&chosen)).unwrap();
        let deep = format!("{}{}", "[".repeat(5000), "]".repeat(5000));
        for ok in [
            format!("{{\"dataDir\":{good},\"z\":{deep}}}"),
            format!("{{\"dataDir\":5,\"n\":1e999,\"dataDir\":{good}}}"),
            format!("{{\"s\":\"\\ud800\",\"dataDir\":{good}}}"),
        ] {
            std::fs::write(&pointer, &ok).unwrap();
            assert_eq!(resolve_data_dir(&get), resolve(&chosen), "{ok}");
        }
        for bad in [
            "{ not json",
            "{\"dataDir\":\"relative/path\"}",
            "null",
            "{\"dataDir\":5}",
            "\u{feff}{}",
            "{\"dataDir\":\"C:\\\\x\"} x",
            "1e999",
        ] {
            std::fs::write(&pointer, bad).unwrap();
            assert_eq!(resolve_data_dir(&get), default_data_dir(&get), "{bad}");
        }
    }

    #[test]
    fn creates_every_subfolder_and_metadata_once() {
        let root = temp_root("root");
        let paths = ensure_data_dir(&root, "0.1.0-test").unwrap();
        let first = std::fs::read_to_string(&paths.database_metadata_file).unwrap();
        let meta: serde_json::Value = serde_json::from_str(&first).unwrap();
        let keys: Vec<&String> = meta.as_object().unwrap().keys().collect();
        assert_eq!(
            keys,
            [
                "appVersion",
                "database",
                "schemaVersion",
                "createdAt",
                "lastIntegrityCheckAt",
                "lastBackupAt"
            ]
        );
        assert_eq!(meta["database"], "sqlite");
        assert_eq!(meta["appVersion"], "0.1.0-test");
        assert_eq!(meta["lastBackupAt"], serde_json::Value::Null);
        let created = meta["createdAt"].as_str().unwrap();
        assert_eq!(
            (created.len(), &created[10..11], &created[23..]),
            (24, "T", "Z")
        );
        assert!(first.ends_with("}\n") && first.starts_with("{\n  \"appVersion\""));
        for sub in DATA_SUBDIRS {
            assert!(Path::new(&join(&[&root, sub])).is_dir(), "{sub}");
        }
        ensure_data_dir(&root, "9.9.9").unwrap();
        assert_eq!(
            std::fs::read_to_string(&paths.database_metadata_file).unwrap(),
            first
        );
    }

    #[test]
    fn mkdir_under_a_file_reports_node_style_error() {
        let root = temp_root("file");
        let file = join(&[&root, "f"]);
        std::fs::write(&file, "x").unwrap();
        let err = ensure_data_dir(&file, "1").unwrap_err();
        let target = join(&[&file, DATA_SUBDIRS[0]]);
        assert_eq!(
            err,
            format!("Error: ENOTDIR: not a directory, mkdir '{target}'")
        );
        let local = temp_root("isdir");
        let env = env_of(&[("LOCALAPPDATA", &local)]);
        let get = |k: &str| env.get(k).cloned();
        let pointer = data_location_pointer_file(&get);
        std::fs::create_dir_all(&pointer).unwrap();
        assert_eq!(
            remember_data_dir(&root, &get).unwrap_err(),
            format!("Error: EISDIR: illegal operation on a directory, open '{pointer}'")
        );
    }
}
