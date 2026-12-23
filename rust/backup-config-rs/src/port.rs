//! The Rust port of `apps/desktop/src/backup-config.ts`, through its bridge shim
//! `apps/desktop/src/backup-config.bridge.ts`.
//!
//! The logic (`load_backup_config`, `save_backup_config`) is generic over [`Effects`]: the file
//! `settings/backup-config.json`. The bridge runs it on [`Mem`], an in-memory copy of what the shim
//! sets up; `rust/app` gives it the real file system. `JSON.parse` is ported on UTF-16 code units,
//! as in JS: a file is accepted or refused exactly where V8 accepts or refuses it (lone surrogate
//! escapes, `1e400`, any nesting depth, a repeated key taking the last value).

#![forbid(unsafe_code)]

use crate::js;
use base64::Engine as _;
use serde_json::Value;
use std::cell::RefCell;
use std::collections::HashMap;

pub(crate) const DEFAULT_RETENTION: f64 = 14.0;
const INVALID: &str = "TypeError: invalid scenario";
const FILE_TOKEN: &str = "<backupConfigFile>";

pub(crate) fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// `Math.min(hi, Math.max(lo, x))`: NaN stays NaN, and `-0` against `lo = 1` gives `1`.
fn js_clamp(lo: f64, hi: f64, x: f64) -> f64 {
    if x.is_nan() {
        x
    } else if x <= lo {
        lo
    } else {
        x.min(hi)
    }
}

// ---------- the config ----------

/// A `BackupConfig` value: `interval` is `'weekly'` when `weekly`, else `'daily'`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct BackupConfig {
    pub(crate) automatic_enabled: bool,
    pub(crate) weekly: bool,
    pub(crate) retention_count: f64,
}

impl BackupConfig {
    /// `{ ...DEFAULT_BACKUP_CONFIG }`.
    pub(crate) fn default_config() -> Self {
        BackupConfig {
            automatic_enabled: true,
            weekly: false,
            retention_count: DEFAULT_RETENTION,
        }
    }

    pub(crate) fn interval(&self) -> &'static str {
        if self.weekly { "weekly" } else { "daily" }
    }

    /// The object JS returns (keys in source order).
    pub(crate) fn to_value(self) -> Value {
        result_object(vec![
            ("automaticEnabled", Value::Bool(self.automatic_enabled)),
            ("interval", Value::from(self.interval())),
            ("retentionCount", js::number(self.retention_count)),
        ])
    }
}

/// An error thrown by `node:fs`: its `code`, `syscall` and message
/// (`EISDIR: illegal operation on a directory, open '<path>'`).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct FsError {
    pub(crate) code: String,
    pub(crate) syscall: String,
    pub(crate) message: String,
}

/// What `backup-config.ts` does to the outside world.
pub(crate) trait Effects {
    /// `existsSync(configFile(paths))`.
    fn exists(&self) -> bool;
    /// `readFileSync(configFile(paths))` (the bytes; the caller decodes UTF-8).
    fn read(&self) -> Result<Vec<u8>, FsError>;
    /// `writeFileSync(configFile(paths), text, 'utf8')`.
    fn write(&self, bytes: &[u8]) -> Result<(), FsError>;
}

/// `loadBackupConfig(paths)`: defaults when the file is missing, unreadable or not JSON, else
/// each field checked on its own.
pub(crate) fn load_backup_config(fx: &impl Effects) -> BackupConfig {
    // A read or parse error is caught (defaults), and so is `raw.automaticEnabled` of `null`.
    let read = || {
        fx.read()
            .ok()
            .filter(|b| b.len() <= MAX_JS_STRING)
            .and_then(|b| json_parse(&units(&String::from_utf8_lossy(&b))))
    };
    let raw = match if fx.exists() { read() } else { None } {
        None | Some(JsVal::Null) => return BackupConfig::default_config(),
        Some(raw) => raw,
    };
    let retention_count = match raw.get("retentionCount") {
        Some(JsVal::Num(n)) if n.is_finite() => js_clamp(1.0, 100.0, n.floor()),
        _ => DEFAULT_RETENTION,
    };
    BackupConfig {
        automatic_enabled: raw.get("automaticEnabled") != Some(&JsVal::Bool(false)),
        weekly: matches!(raw.get("interval"), Some(JsVal::Str(s)) if *s == units("weekly")),
        retention_count,
    }
}

/// `saveBackupConfig(paths, config)`: normalizes, writes pretty JSON plus a newline, returns it.
pub(crate) fn save_backup_config(
    fx: &impl Effects,
    config: &BackupConfig,
) -> Result<BackupConfig, FsError> {
    // `Math.floor(n) || 14`: NaN, 0 and -0 are falsy.
    let floored = config.retention_count.floor();
    let count = if floored.is_nan() || floored == 0.0 {
        DEFAULT_RETENTION
    } else {
        floored
    };
    let next = BackupConfig {
        retention_count: js_clamp(1.0, 100.0, count),
        ..*config
    };
    // `JSON.stringify(next, null, 2)` of this flat object (the count is a whole number 1..=100).
    let text = format!(
        "{{\n  \"automaticEnabled\": {},\n  \"interval\": \"{}\",\n  \"retentionCount\": {}\n}}\n",
        next.automatic_enabled,
        next.interval(),
        js::number_to_string(next.retention_count)
    );
    fx.write(text.as_bytes())?;
    Ok(next)
}

// ---------- JSON.parse on UTF-16 ----------

/// `readFileSync(file, 'utf8')` throws `ERR_STRING_TOO_LONG` (caught: defaults) for more bytes than
/// V8's longest string (`0x1fffffe8`), and `ERR_FS_FILE_TOO_LARGE` past 2 GiB.
const MAX_JS_STRING: usize = 0x1fff_ffe8;

/// Containers nested deeper than this are checked but not kept (no consumer reads them, and a
/// deep tree would overflow the stack when dropped).
const KEEP_DEPTH: usize = 4;

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum JsVal {
    Null,
    Bool(bool),
    Num(f64),
    Str(Vec<u16>),
    Arr(Vec<JsVal>),
    /// Own properties in creation order; a repeated key keeps its place and takes the last value.
    Obj(Vec<(Vec<u16>, JsVal)>),
    /// A container below [`KEEP_DEPTH`].
    Deep,
}

impl JsVal {
    /// `value[key]` of an object's own property (JSON objects have no others that matter here:
    /// a `__proto__` key is an own data property, not the prototype).
    fn get(&self, key: &str) -> Option<&JsVal> {
        let JsVal::Obj(fields) = self else {
            return None;
        };
        let key = units(key);
        fields.iter().find(|(k, _)| *k == key).map(|(_, v)| v)
    }
}

struct Cursor<'a> {
    s: &'a [u16],
    i: usize,
}

impl Cursor<'_> {
    fn ws(&mut self) {
        while matches!(self.s.get(self.i), Some(0x20 | 0x09 | 0x0A | 0x0D)) {
            self.i += 1;
        }
    }

    fn eat(&mut self, c: u8) -> bool {
        let hit = self.s.get(self.i) == Some(&u16::from(c));
        if hit {
            self.i += 1;
        }
        hit
    }

    fn literal(&mut self, word: &str, value: JsVal) -> Option<JsVal> {
        let word = units(word);
        let hit = self.s.get(self.i..self.i + word.len()) == Some(&word[..]);
        self.i += word.len();
        hit.then_some(value)
    }

    fn digits(&mut self) -> usize {
        let start = self.i;
        while matches!(self.s.get(self.i), Some(0x30..=0x39)) {
            self.i += 1;
        }
        self.i - start
    }

    fn number(&mut self) -> Option<JsVal> {
        let start = self.i;
        self.eat(b'-');
        if !self.eat(b'0') && self.digits() == 0 {
            return None;
        }
        if self.eat(b'.') && self.digits() == 0 {
            return None;
        }
        if self.eat(b'e') || self.eat(b'E') {
            let _ = self.eat(b'+') || self.eat(b'-');
            if self.digits() == 0 {
                return None;
            }
        }
        let text = String::from_utf16_lossy(&self.s[start..self.i]);
        text.parse::<f64>().ok().map(JsVal::Num)
    }

    fn string(&mut self) -> Option<Vec<u16>> {
        if !self.eat(b'"') {
            return None;
        }
        let mut out = Vec::new();
        loop {
            let unit = *self.s.get(self.i)?;
            self.i += 1;
            match unit {
                0x22 => return Some(out),
                0x00..=0x1F => return None,
                0x5C => {
                    let escape = *self.s.get(self.i)?;
                    self.i += 1;
                    out.push(match escape {
                        0x22 | 0x5C | 0x2F => escape,
                        0x62 => 0x08,
                        0x66 => 0x0C,
                        0x6E => 0x0A,
                        0x72 => 0x0D,
                        0x74 => 0x09,
                        0x75 => {
                            let hex = String::from_utf16(self.s.get(self.i..self.i + 4)?).ok()?;
                            if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                                return None;
                            }
                            self.i += 4;
                            u16::from_str_radix(&hex, 16).ok()?
                        }
                        _ => return None,
                    });
                }
                _ => out.push(unit),
            }
        }
    }

    fn key(&mut self) -> Option<Vec<u16>> {
        self.ws();
        let key = self.string()?;
        self.ws();
        self.eat(b':').then_some(key)
    }
}

/// `JSON.parse(text)`; `None` where it throws a SyntaxError. Iterative: any depth parses.
pub(crate) fn json_parse(text: &[u16]) -> Option<JsVal> {
    enum Frame {
        Arr(Vec<JsVal>),
        Obj(Vec<(Vec<u16>, JsVal)>, Vec<u16>, HashMap<Vec<u16>, usize>),
    }
    let mut p = Cursor { s: text, i: 0 };
    let mut stack: Vec<Frame> = Vec::new();
    loop {
        p.ws();
        let mut value = match *p.s.get(p.i)? {
            0x7B => {
                p.i += 1;
                p.ws();
                if p.eat(b'}') {
                    JsVal::Obj(Vec::new())
                } else {
                    let key = p.key()?;
                    stack.push(Frame::Obj(Vec::new(), key, HashMap::new()));
                    continue;
                }
            }
            0x5B => {
                p.i += 1;
                p.ws();
                if p.eat(b']') {
                    JsVal::Arr(Vec::new())
                } else {
                    stack.push(Frame::Arr(Vec::new()));
                    continue;
                }
            }
            0x22 => JsVal::Str(p.string()?),
            0x74 => p.literal("true", JsVal::Bool(true))?,
            0x66 => p.literal("false", JsVal::Bool(false))?,
            0x6E => p.literal("null", JsVal::Null)?,
            _ => p.number()?,
        };
        if matches!(value, JsVal::Obj(_) | JsVal::Arr(_)) && stack.len() >= KEEP_DEPTH {
            value = JsVal::Deep;
        }
        loop {
            p.ws();
            let closed = match stack.last_mut() {
                None => return (p.i == text.len()).then_some(value),
                Some(Frame::Arr(items)) => {
                    items.push(value);
                    if p.eat(b',') {
                        break;
                    }
                    if !p.eat(b']') {
                        return None;
                    }
                    JsVal::Arr(std::mem::take(items))
                }
                Some(Frame::Obj(fields, key, index)) => {
                    // A repeated key is found by hash: a file of many keys parses in linear time.
                    let name = std::mem::take(key);
                    match index.get(&name) {
                        Some(&at) => fields[at].1 = value,
                        None => {
                            index.insert(name.clone(), fields.len());
                            fields.push((name, value));
                        }
                    }
                    if p.eat(b',') {
                        *key = p.key()?;
                        break;
                    }
                    if !p.eat(b'}') {
                        return None;
                    }
                    JsVal::Obj(std::mem::take(fields))
                }
            };
            stack.pop();
            value = if stack.len() >= KEEP_DEPTH {
                JsVal::Deep
            } else {
                closed
            };
        }
    }
}

// ---------- the bridge: scenarios on in-memory effects ----------

type Fields<'a> = &'a [(Vec<u16>, JsVal)];

fn obj<'a>(value: &'a JsVal, required: &[&str], optional: &[&str]) -> Result<Fields<'a>, String> {
    let JsVal::Obj(fields) = value else {
        return Err(INVALID.into());
    };
    let known = |k: &Vec<u16>| {
        required
            .iter()
            .chain(optional)
            .any(|name| units(name) == *k)
    };
    if !fields.iter().all(|(k, _)| known(k))
        || !required.iter().all(|name| value.get(name).is_some())
    {
        return Err(INVALID.into());
    }
    Ok(fields)
}

fn str_of(value: Option<&JsVal>) -> Result<String, String> {
    match value {
        Some(JsVal::Str(s)) => Ok(String::from_utf16_lossy(s)),
        _ => Err(INVALID.into()),
    }
}

/// A scenario number: a JSON number or `"NaN"`, `"Infinity"`, `"-Infinity"`, `"-0"`.
fn num_of(value: Option<&JsVal>) -> Result<f64, String> {
    match value {
        Some(JsVal::Num(n)) => Ok(*n),
        Some(JsVal::Str(_)) => match str_of(value)?.as_str() {
            w @ ("NaN" | "Infinity" | "-Infinity" | "-0") => w.parse().map_err(|_| INVALID.into()),
            _ => Err(INVALID.into()),
        },
        _ => Err(INVALID.into()),
    }
}

fn scenario(input: &str) -> Result<JsVal, String> {
    json_parse(&units(input)).ok_or_else(|| INVALID.to_string())
}

fn config_of(value: Option<&JsVal>) -> Result<BackupConfig, String> {
    let value = value.ok_or_else(|| INVALID.to_string())?;
    obj(
        value,
        &["automaticEnabled", "interval", "retentionCount"],
        &[],
    )?;
    let Some(JsVal::Bool(automatic_enabled)) = value.get("automaticEnabled") else {
        return Err(INVALID.into());
    };
    let weekly = match str_of(value.get("interval"))?.as_str() {
        "daily" => false,
        "weekly" => true,
        _ => return Err(INVALID.into()),
    };
    Ok(BackupConfig {
        automatic_enabled: *automatic_enabled,
        weekly,
        retention_count: num_of(value.get("retentionCount"))?,
    })
}

#[derive(Clone, Debug, PartialEq)]
enum MemFile {
    Directory,
    Bytes(Vec<u8>),
}

fn file_of(value: Option<&JsVal>) -> Result<Option<MemFile>, String> {
    let Some(value) = value else { return Ok(None) };
    let [(key, item)] = obj(value, &[], &["text", "base64", "directory"])? else {
        return Err(INVALID.into());
    };
    match String::from_utf16_lossy(key).as_str() {
        "directory" if *item == JsVal::Bool(true) => Ok(Some(MemFile::Directory)),
        "text" => Ok(Some(MemFile::Bytes(str_of(Some(item))?.into_bytes()))),
        "base64" => {
            // The shim's `/^[A-Za-z0-9+/]*={0,2}$/` with a length divisible by 4 is canonical padding;
            // Buffer ignores the unused bits of the last character.
            let engine = base64::engine::GeneralPurpose::new(
                &base64::alphabet::STANDARD,
                base64::engine::GeneralPurposeConfig::new().with_decode_allow_trailing_bits(true),
            );
            let bytes = engine
                .decode(str_of(Some(item))?)
                .map_err(|_| INVALID.to_string())?;
            Ok(Some(MemFile::Bytes(bytes)))
        }
        _ => Err(INVALID.into()),
    }
}

/// The shim's temp folder: `settings/` (present or not) and `settings/backup-config.json`.
pub(crate) struct Mem {
    parent: bool,
    readonly: bool,
    file: RefCell<Option<MemFile>>,
}

impl Mem {
    fn error(code: &str, text: &str) -> FsError {
        FsError {
            code: code.into(),
            syscall: "open".into(),
            message: format!("{code}: {text}, open '{FILE_TOKEN}'"),
        }
    }

    fn file_after(&self) -> Value {
        result_object(vec![match &*self.file.borrow() {
            None => ("none", Value::Bool(true)),
            Some(MemFile::Directory) => ("directory", Value::Bool(true)),
            Some(MemFile::Bytes(b)) => (
                "base64",
                Value::from(base64::engine::general_purpose::STANDARD.encode(b)),
            ),
        }])
    }
}

impl Effects for Mem {
    fn exists(&self) -> bool {
        self.file.borrow().is_some()
    }

    fn read(&self) -> Result<Vec<u8>, FsError> {
        match &*self.file.borrow() {
            Some(MemFile::Bytes(b)) => Ok(b.clone()),
            Some(MemFile::Directory) => {
                Err(Mem::error("EISDIR", "illegal operation on a directory"))
            }
            None => Err(Mem::error("ENOENT", "no such file or directory")),
        }
    }

    fn write(&self, bytes: &[u8]) -> Result<(), FsError> {
        if !self.parent {
            return Err(Mem::error("ENOENT", "no such file or directory"));
        }
        if *self.file.borrow() == Some(MemFile::Directory) {
            return Err(Mem::error("EISDIR", "illegal operation on a directory"));
        }
        if self.readonly {
            return Err(Mem::error("EPERM", "operation not permitted"));
        }
        *self.file.borrow_mut() = Some(MemFile::Bytes(bytes.to_vec()));
        Ok(())
    }
}

fn result_object(entries: Vec<(&str, Value)>) -> Value {
    Value::Object(
        entries
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect(),
    )
}

/// Port of `defaultBackupConfig`.
pub fn default_backup_config() -> Result<serde_json::Value, String> {
    Ok(BackupConfig::default_config().to_value())
}

/// Port of `loadBackupConfigOnce`.
pub fn load_backup_config_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &[], &["file"])?;
    let mem = Mem {
        parent: true,
        readonly: false,
        file: RefCell::new(file_of(s.get("file"))?),
    };
    let config = load_backup_config(&mem);
    Ok(result_object(vec![("result", config.to_value())]))
}

/// Port of `saveBackupConfigOnce`.
pub fn save_backup_config_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &["config"], &["file", "parent", "readonly"])?;
    let config = config_of(s.get("config"))?;
    let file = file_of(s.get("file"))?;
    let parent = match s.get("parent") {
        None => true,
        Some(v) => match str_of(Some(v))?.as_str() {
            "present" => true,
            "missing" if file.is_none() => false,
            _ => return Err(INVALID.into()),
        },
    };
    let readonly = match s.get("readonly") {
        None => false,
        Some(JsVal::Bool(b)) => *b,
        Some(_) => return Err(INVALID.into()),
    };
    if readonly && !matches!(file, Some(MemFile::Bytes(_))) {
        return Err(INVALID.into());
    }
    let mem = Mem {
        parent,
        readonly,
        file: RefCell::new(file),
    };
    let outcome = match save_backup_config(&mem, &config) {
        Ok(saved) => ("result", saved.to_value()),
        Err(e) => (
            "error",
            result_object(vec![
                ("name", Value::from("Error")),
                ("message", Value::from(e.message)),
                ("code", Value::from(e.code)),
                ("syscall", Value::from(e.syscall)),
            ]),
        ),
    };
    Ok(result_object(vec![outcome, ("file", mem.file_after())]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(text: &str) -> BackupConfig {
        let mem = Mem {
            parent: true,
            readonly: false,
            file: RefCell::new(Some(MemFile::Bytes(text.as_bytes().to_vec()))),
        };
        load_backup_config(&mem)
    }

    #[test]
    fn load_checks_each_field_like_js() {
        let weekly = BackupConfig {
            weekly: true,
            ..BackupConfig::default_config()
        };
        assert_eq!(load(r#"{"interval":"daily","interval":"weekly"}"#), weekly);
        assert_eq!(load(r#"{"x":"\ud800","interval":"weekly"}"#), weekly);
        assert_eq!(
            load(r#"{"__proto__":{"interval":"weekly"}}"#),
            BackupConfig::default_config()
        );
        assert_eq!(
            load("\u{FEFF}{\"interval\":\"weekly\"}"),
            BackupConfig::default_config()
        );
        assert_eq!(load(r#"{"retentionCount":1e400}"#).retention_count, 14.0);
        assert_eq!(load(r#"{"retentionCount":-0}"#).retention_count, 1.0);
        assert_eq!(load(r#"{"retentionCount":99.9}"#).retention_count, 99.0);
        assert!(!load(r#"{"automaticEnabled":false}"#).automatic_enabled);
        assert!(load(r#"{"automaticEnabled":0}"#).automatic_enabled);
        let deep = format!(
            "{{\"interval\":\"weekly\",\"d\":{}{}}}",
            "[".repeat(100_000),
            "]".repeat(100_000)
        );
        assert_eq!(load(&deep), weekly);
        let many: String = (0..200_000).map(|i| format!("\"k{i}\":0,")).collect();
        assert_eq!(load(&format!("{{{many}\"interval\":\"weekly\"}}")), weekly);
    }

    #[test]
    fn save_uses_floor_or_default_then_clamps() {
        let mem = Mem {
            parent: true,
            readonly: false,
            file: RefCell::new(None),
        };
        let save = |n: f64| {
            let config = BackupConfig {
                retention_count: n,
                ..BackupConfig::default_config()
            };
            save_backup_config(&mem, &config).map(|c| c.retention_count)
        };
        assert_eq!(save(f64::NAN), Ok(14.0));
        assert_eq!(save(-0.0), Ok(14.0));
        assert_eq!(save(0.5), Ok(14.0));
        assert_eq!(save(-0.5), Ok(1.0));
        assert_eq!(save(f64::INFINITY), Ok(100.0));
        assert_eq!(save(3.9), Ok(3.0));
        let written = mem.file_after();
        assert_eq!(
            written["base64"],
            base64::engine::general_purpose::STANDARD
                .encode("{\n  \"automaticEnabled\": true,\n  \"interval\": \"daily\",\n  \"retentionCount\": 3\n}\n")
        );
    }
}
