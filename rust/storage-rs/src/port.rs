//! The Rust port of `apps/desktop/src/storage.ts` (database metadata, storage sizes, backups:
//! create, list, verify, restore, prune), through the bridge shim
//! `apps/desktop/src/storage.bridge.ts`.
//!
//! The logic works on the real file system, as the original does, through `fs_*` helpers that
//! give Node's results and errors on Windows (`existsSync`, `statSync`, `readdirSync`, `cpSync`,
//! `rmSync`, `renameSync`, `mkdirSync({ recursive })`, the read and write calls). The clock,
//! `randomBytes` and `statfsSync` come from `Env`: the bridge fixes them per scenario, `rust/app`
//! gives the real ones. Paths are strings joined with Node's `path.win32` (`node-path`).
//!
//! JS semantics kept: values are what `JSON.parse` builds (UTF-16 strings, V8 key order: array
//! indexes ascending, then creation order), object spread (`{ ...'ab' }` gives index keys),
//! `JSON.stringify(v, null, 2)` with its `RangeError` past V8's stack, `Date#toISOString`,
//! `String#trim`, and `localeCompare` (ICU root collation, the `en-US` default).

use crate::js;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use node_path::utf16 as np;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::cell::Cell;
use std::collections::HashMap;
use std::fs;
use std::time::UNIX_EPOCH;

pub(crate) type U16 = Vec<u16>;

pub(crate) fn units(text: &str) -> U16 {
    text.encode_utf16().collect()
}

// ---------- values as JSON.parse builds them ----------

/// A value as `JSON.parse` builds it. Object fields are kept in V8's enumeration order.
#[derive(Debug, PartialEq)]
pub(crate) enum Js {
    Null,
    Bool(bool),
    Num(f64),
    Str(U16),
    Arr(Vec<Js>),
    Obj(Vec<(U16, Js)>),
}

impl Drop for Js {
    /// Frees nested values with a loop: a deep file cannot overflow the stack.
    fn drop(&mut self) {
        fn children(v: &mut Js, stack: &mut Vec<Js>) {
            match v {
                Js::Arr(items) => stack.append(items),
                Js::Obj(fields) => stack.extend(fields.drain(..).map(|(_, v)| v)),
                _ => {}
            }
        }
        let mut stack = Vec::new();
        children(self, &mut stack);
        while let Some(mut v) = stack.pop() {
            children(&mut v, &mut stack);
        }
    }
}

impl Clone for Js {
    /// Copies with a loop, like `Drop`: leaves first, each container built from its copied items.
    fn clone(&self) -> Js {
        enum Step<'a> {
            Visit(&'a Js),
            Arr(usize),
            Obj(&'a [(U16, Js)]),
        }
        let (mut steps, mut done) = (vec![Step::Visit(self)], Vec::new());
        while let Some(step) = steps.pop() {
            let copy = match step {
                Step::Visit(Js::Arr(items)) => {
                    steps.push(Step::Arr(items.len()));
                    steps.extend(items.iter().rev().map(Step::Visit));
                    continue;
                }
                Step::Visit(Js::Obj(fields)) => {
                    steps.push(Step::Obj(fields));
                    steps.extend(fields.iter().rev().map(|(_, v)| Step::Visit(v)));
                    continue;
                }
                Step::Visit(Js::Null) => Js::Null,
                Step::Visit(Js::Bool(b)) => Js::Bool(*b),
                Step::Visit(Js::Num(n)) => Js::Num(*n),
                Step::Visit(Js::Str(s)) => Js::Str(s.clone()),
                Step::Arr(n) => Js::Arr(done.split_off(done.len() - n)),
                Step::Obj(fields) => {
                    let values = done.split_off(done.len() - fields.len());
                    Js::Obj(fields.iter().map(|(k, _)| k.clone()).zip(values).collect())
                }
            };
            done.push(copy);
        }
        done.pop().unwrap_or(Js::Null)
    }
}

/// The index of an array-index key: a canonical decimal below 2^32 - 1.
fn array_index(key: &[u16]) -> Option<u32> {
    let text = String::from_utf16(key).ok()?;
    let canonical =
        text.bytes().all(|b| b.is_ascii_digit()) && (text == "0" || !text.starts_with('0'));
    text.parse().ok().filter(|&i| canonical && i < u32::MAX)
}

/// An object from fields in creation order: a repeated key keeps its first place and last value.
fn object(fields: Vec<(U16, Js)>) -> Js {
    let mut out: Vec<(U16, Js)> = Vec::with_capacity(fields.len());
    let mut at: HashMap<U16, usize> = HashMap::new();
    for (k, v) in fields {
        match at.get(&k) {
            Some(&i) => out[i].1 = v,
            None => {
                at.insert(k.clone(), out.len());
                out.push((k, v));
            }
        }
    }
    // Stable: the named keys keep their creation order after the indexes.
    out.sort_by_key(|(k, _)| array_index(k).map_or((1, 0), |i| (0, i)));
    Js::Obj(out)
}

fn obj(fields: Vec<(&str, Js)>) -> Js {
    Js::Obj(fields.into_iter().map(|(k, v)| (units(k), v)).collect())
}

/// `value[key]` for a key no prototype has; `None` is `undefined`. Reading from `null` throws.
fn get<'a>(value: &'a Js, key: &str) -> Result<Option<&'a Js>, Thrown> {
    let name = units(key);
    match value {
        Js::Null => Err(Thrown::new(
            "TypeError",
            format!("Cannot read properties of null (reading '{key}')"),
        )),
        Js::Obj(fields) => Ok(fields.iter().find(|(k, _)| *k == name).map(|(_, v)| v)),
        _ => Ok(None),
    }
}

fn truthy(value: &Js) -> bool {
    match value {
        Js::Null => false,
        Js::Bool(b) => *b,
        Js::Num(n) => *n != 0.0 && !n.is_nan(),
        Js::Str(s) => !s.is_empty(),
        _ => true,
    }
}

/// The string in `value`, when `typeof value === 'string'`.
fn string(value: Option<&Js>) -> Option<&U16> {
    match value {
        Some(Js::Str(s)) => Some(s),
        _ => None,
    }
}

/// The own enumerable fields `{ ...value }` copies: an object's fields, a string's or an array's
/// items under their indexes; nothing for other values.
fn spread(value: &Js) -> Vec<(U16, Js)> {
    match value {
        Js::Obj(fields) => fields.clone(),
        Js::Str(s) => s
            .iter()
            .enumerate()
            .map(|(i, &c)| (units(&i.to_string()), Js::Str(vec![c])))
            .collect(),
        Js::Arr(items) => items
            .iter()
            .enumerate()
            .map(|(i, v)| (units(&i.to_string()), v.clone()))
            .collect(),
        _ => Vec::new(),
    }
}

// ---------- JSON.parse (every failure is caught where storage.ts parses) ----------

struct Parser<'a> {
    s: &'a [u16],
    i: usize,
}

impl Parser<'_> {
    fn peek(&self) -> Option<u16> {
        self.s.get(self.i).copied()
    }

    fn ws(&mut self) {
        while matches!(self.peek(), Some(0x20 | 0x09 | 0x0A | 0x0D)) {
            self.i += 1;
        }
    }

    fn eat(&mut self, c: u8) -> bool {
        let hit = self.peek() == Some(c.into());
        self.i += usize::from(hit);
        hit
    }

    fn digits(&mut self) -> bool {
        let start = self.i;
        while matches!(self.peek(), Some(0x30..=0x39)) {
            self.i += 1;
        }
        self.i > start
    }

    fn number(&mut self) -> Option<Js> {
        let start = self.i;
        self.eat(b'-');
        if self.eat(b'0') {
            if matches!(self.peek(), Some(0x30..=0x39)) {
                return None;
            }
        } else if !self.digits() {
            return None;
        }
        if self.eat(b'.') && !self.digits() {
            return None;
        }
        if self.eat(b'e') || self.eat(b'E') {
            let _ = self.eat(b'+') || self.eat(b'-');
            if !self.digits() {
                return None;
            }
        }
        // Rust parses a JSON number to the nearest double, as JS does.
        String::from_utf16_lossy(&self.s[start..self.i])
            .parse()
            .ok()
            .map(Js::Num)
    }

    /// A string at the cursor (an opening `"`).
    fn string(&mut self) -> Option<U16> {
        let mut out = Vec::new();
        loop {
            self.i += 1;
            match self.peek()? {
                0x22 => {
                    self.i += 1;
                    return Some(out);
                }
                0x00..=0x1F => return None,
                0x5C => {
                    self.i += 1;
                    out.push(match self.peek()? {
                        0x22 => 0x22,
                        0x5C => 0x5C,
                        0x2F => 0x2F,
                        0x62 => 8,
                        0x66 => 0x0C,
                        0x6E => 0x0A,
                        0x72 => 0x0D,
                        0x74 => 9,
                        0x75 => {
                            let hex = self.s.get(self.i + 1..self.i + 5)?;
                            self.i += 4;
                            u16::from_str_radix(&String::from_utf16(hex).ok()?, 16).ok()?
                        }
                        _ => return None,
                    });
                }
                c => out.push(c),
            }
        }
    }

    fn literal(&mut self, word: &str, value: Js) -> Option<Js> {
        let w = units(word);
        (self.s.get(self.i..self.i + w.len()) == Some(&w[..])).then(|| {
            self.i += w.len();
            value
        })
    }

    fn key(&mut self) -> Option<U16> {
        if self.peek() != Some(0x22) {
            return None;
        }
        let key = self.string()?;
        self.ws();
        self.eat(b':').then_some(key)
    }
}

/// `JSON.parse(text)`, or `None` where it throws. Iterative: any depth.
pub(crate) fn json_parse(text: &[u16]) -> Option<Js> {
    enum Frame {
        Arr(Vec<Js>),
        Obj(Vec<(U16, Js)>, U16),
    }
    let mut p = Parser { s: text, i: 0 };
    let mut stack: Vec<Frame> = Vec::new();
    loop {
        p.ws();
        let mut value = match p.peek()? {
            0x7B => {
                p.i += 1;
                p.ws();
                if !p.eat(b'}') {
                    stack.push(Frame::Obj(Vec::new(), p.key()?));
                    continue;
                }
                Js::Obj(Vec::new())
            }
            0x5B => {
                p.i += 1;
                p.ws();
                if !p.eat(b']') {
                    stack.push(Frame::Arr(Vec::new()));
                    continue;
                }
                Js::Arr(Vec::new())
            }
            0x22 => Js::Str(p.string()?),
            0x2D | 0x30..=0x39 => p.number()?,
            0x74 => p.literal("true", Js::Bool(true))?,
            0x66 => p.literal("false", Js::Bool(false))?,
            0x6E => p.literal("null", Js::Null)?,
            _ => return None,
        };
        loop {
            p.ws();
            value = match stack.last_mut() {
                None => return (p.i == text.len()).then_some(value),
                Some(Frame::Arr(items)) => {
                    items.push(value);
                    if p.eat(b',') {
                        break;
                    }
                    if !p.eat(b']') {
                        return None;
                    }
                    Js::Arr(std::mem::take(items))
                }
                Some(Frame::Obj(fields, key)) => {
                    fields.push((std::mem::take(key), value));
                    if p.eat(b',') {
                        p.ws();
                        *key = p.key()?;
                        break;
                    }
                    if !p.eat(b'}') {
                        return None;
                    }
                    object(std::mem::take(fields))
                }
            };
            stack.pop();
        }
    }
}

// ---------- JSON.stringify ----------

/// The nesting depth (the outer value is 0) at which V8 in Electron 45's main process runs out of
/// stack in `JSON.stringify` with an indent: `RangeError`. Measured on Electron 45.7.0 (Node 26
/// stops earlier: 2955 arrays, 1552 objects); the recorded cases stay outside that band.
const INDENT_DEPTH_LIMIT: usize = 3884;

/// `JSON.stringify(value, null, indent)` (`indent` 0: compact). Iterative: any depth.
pub(crate) fn json_stringify(value: &Js, indent: usize) -> Result<String, Thrown> {
    enum Step<'a> {
        Value(String, &'a Js, usize),
        Text(String),
    }
    let pad = |d: usize| match indent {
        0 => String::new(),
        _ => format!("\n{}", " ".repeat(indent * d)),
    };
    let mut out = String::new();
    let mut steps = vec![Step::Value(String::new(), value, 0)];
    while let Some(step) = steps.pop() {
        let (prefix, value, depth) = match step {
            Step::Text(text) => {
                out.push_str(&text);
                continue;
            }
            Step::Value(prefix, value, depth) => (prefix, value, depth),
        };
        out.push_str(&prefix);
        let (open, close, items): (char, char, Vec<(Option<&U16>, &Js)>) = match value {
            Js::Bool(b) => {
                out.push_str(if *b { "true" } else { "false" });
                continue;
            }
            Js::Num(n) if n.is_finite() => {
                out.push_str(&js::number_to_string(*n));
                continue;
            }
            Js::Null | Js::Num(_) => {
                out.push_str("null");
                continue;
            }
            Js::Str(s) => {
                quote(s, &mut out);
                continue;
            }
            Js::Arr(items) => ('[', ']', items.iter().map(|v| (None, v)).collect()),
            Js::Obj(fields) => ('{', '}', fields.iter().map(|(k, v)| (Some(k), v)).collect()),
        };
        if indent > 0 && depth >= INDENT_DEPTH_LIMIT {
            return Err(Thrown::new(
                "RangeError",
                "Maximum call stack size exceeded".into(),
            ));
        }
        out.push(open);
        let end = if items.is_empty() {
            String::new()
        } else {
            pad(depth)
        };
        steps.push(Step::Text(format!("{end}{close}")));
        for (i, (key, item)) in items.into_iter().enumerate().rev() {
            let mut prefix = if i > 0 {
                ",".to_string()
            } else {
                String::new()
            };
            prefix.push_str(&pad(depth + 1));
            if let Some(k) = key {
                quote(k, &mut prefix);
                prefix.push_str(if indent > 0 { ": " } else { ":" });
            }
            steps.push(Step::Value(prefix, item, depth + 1));
        }
    }
    Ok(out)
}

/// A JSON string, well-formed: control characters and lone surrogates as `\uXXXX`.
fn quote(s: &[u16], out: &mut String) {
    out.push('"');
    for c in char::decode_utf16(s.iter().copied()) {
        match c {
            Ok('"') => out.push_str("\\\""),
            Ok('\\') => out.push_str("\\\\"),
            Ok('\u{8}') => out.push_str("\\b"),
            Ok('\u{c}') => out.push_str("\\f"),
            Ok('\n') => out.push_str("\\n"),
            Ok('\r') => out.push_str("\\r"),
            Ok('\t') => out.push_str("\\t"),
            Ok(c) if c < ' ' => out.push_str(&format!("\\u{:04x}", c as u32)),
            Ok(c) => out.push(c),
            Err(e) => out.push_str(&format!("\\u{:04x}", e.unpaired_surrogate())),
        }
    }
    out.push('"');
}

/// `JSON.stringify(value, null, 2) + '\n'`, as storage.ts writes its JSON files.
fn pretty(value: &Js) -> Result<String, Thrown> {
    Ok(json_stringify(value, 2)? + "\n")
}

// ---------- dates, hex, trim ----------

/// `new Date(ms).toISOString()` for a time value in the `Date` range.
pub(crate) fn iso(ms: f64) -> String {
    let days = (ms / 86_400_000.0).floor();
    let rem = (ms - days * 86_400_000.0) as i64;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let year = match year {
        0..=9999 => format!("{year:04}"),
        y if y < 0 => format!("-{:06}", -y),
        y => format!("+{y:06}"),
    };
    let (h, m, s, milli) = (
        rem / 3_600_000,
        rem / 60_000 % 60,
        rem / 1000 % 60,
        rem % 1000,
    );
    format!("{year}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}.{milli:03}Z")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

/// `String.prototype.trim`: JS white space and line terminators.
fn trim(s: &[u16]) -> &[u16] {
    let ws = |c: &u16| {
        matches!(
            c,
            0x09..=0x0D
                | 0x20
                | 0xA0
                | 0x1680
                | 0x2000..=0x200A
                | 0x2028
                | 0x2029
                | 0x202F
                | 0x205F
                | 0x3000
                | 0xFEFF
        )
    };
    let start = s.iter().position(|c| !ws(c)).unwrap_or(s.len());
    let end = s.iter().rposition(|c| !ws(c)).map_or(start, |i| i + 1);
    &s[start..end]
}

/// `readFileSync(file, 'utf8')` as UTF-16: malformed bytes become U+FFFD, a BOM stays.
fn utf8_units(bytes: &[u8]) -> U16 {
    units(&String::from_utf8_lossy(bytes))
}

// ---------- errors ----------

/// What a JS function throws: its class, message and, for Node errors, `code` and `syscall`.
#[derive(Debug, PartialEq)]
pub(crate) struct Thrown {
    pub(crate) name: &'static str,
    pub(crate) message: String,
    pub(crate) code: Option<&'static str>,
    pub(crate) syscall: Option<&'static str>,
}

impl Thrown {
    fn new(name: &'static str, message: String) -> Thrown {
        Thrown {
            name,
            message,
            code: None,
            syscall: None,
        }
    }

    fn error(message: &str) -> Thrown {
        Thrown::new("Error", message.into())
    }

    /// A Node `ERR_*` error (`cpSync`, `rmSync`).
    fn code(
        name: &'static str,
        code: &'static str,
        syscall: Option<&'static str>,
        m: String,
    ) -> Thrown {
        Thrown {
            name,
            message: m,
            code: Some(code),
            syscall,
        }
    }
}

/// A libuv error, as Node words it: `CODE: description, syscall 'path'[ -> 'dest']`.
fn uv(code: &'static str, syscall: &'static str, path: Option<&str>, dest: Option<&str>) -> Thrown {
    let text = match code {
        "ENOENT" => "no such file or directory",
        "EPERM" => "operation not permitted",
        "EEXIST" => "file already exists",
        "ENOTDIR" => "not a directory",
        "EISDIR" => "illegal operation on a directory",
        "ENOTEMPTY" => "directory not empty",
        "EBUSY" => "resource busy or locked",
        "EACCES" => "permission denied",
        _ => "unknown error",
    };
    let mut message = format!("{code}: {text}, {syscall}");
    if let Some(p) = path {
        message.push_str(&format!(" '{p}'"));
    }
    if let Some(d) = dest {
        message.push_str(&format!(" -> '{d}'"));
    }
    Thrown {
        name: "Error",
        message,
        code: Some(code),
        syscall: Some(syscall),
    }
}

/// An I/O error as libuv maps its Windows error code.
fn io(e: &std::io::Error, syscall: &'static str, path: &str, dest: Option<&str>) -> Thrown {
    let code = match e.raw_os_error() {
        Some(2 | 3 | 15 | 123 | 161 | 4392) => "ENOENT",
        Some(5 | 1314) => "EPERM",
        Some(80 | 183) => "EEXIST",
        Some(145) => "ENOTEMPTY",
        Some(32 | 33) => "EBUSY",
        Some(267) => "ENOTDIR",
        _ if e.kind() == std::io::ErrorKind::NotFound => "ENOENT",
        _ => "UNKNOWN",
    };
    uv(code, syscall, Some(path), dest)
}

// ---------- Node's fs, on Windows ----------

fn join(parts: &[&str]) -> String {
    node_path::join(parts)
}

/// `existsSync`: follows links; any error is `false`.
fn exists(p: &str) -> bool {
    fs::metadata(p).is_ok()
}

fn fs_stat(p: &str) -> Result<fs::Metadata, Thrown> {
    fs::metadata(p).map_err(|e| io(&e, "stat", p, None))
}

/// `readdirSync(p, { withFileTypes: true })`: names with "is a folder" (false for a link).
fn fs_readdir(p: &str) -> Result<Vec<(String, bool)>, Thrown> {
    match fs::metadata(p) {
        Err(e) => return Err(io(&e, "scandir", p, None)),
        Ok(m) if !m.is_dir() => return Err(uv("ENOTDIR", "scandir", Some(p), None)),
        Ok(_) => {}
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(p).map_err(|e| io(&e, "scandir", p, None))? {
        let entry = entry.map_err(|e| io(&e, "scandir", p, None))?;
        let kind = entry.file_type().map_err(|e| io(&e, "scandir", p, None))?;
        out.push((
            entry.file_name().to_string_lossy().into_owned(),
            kind.is_dir(),
        ));
    }
    Ok(out)
}

/// `readFileSync(p)`: a folder opens and fails on `read`, with no path in the message.
fn fs_read(p: &str) -> Result<Vec<u8>, Thrown> {
    if fs::metadata(p).is_ok_and(|m| m.is_dir()) {
        return Err(uv("EISDIR", "read", None, None));
    }
    fs::read(p).map_err(|e| io(&e, "open", p, None))
}

/// `writeFileSync(p, text, 'utf8')`.
fn fs_write(p: &str, text: &str) -> Result<(), Thrown> {
    if fs::metadata(p).is_ok_and(|m| m.is_dir()) {
        return Err(uv("EISDIR", "open", Some(p), None));
    }
    fs::write(p, text).map_err(|e| io(&e, "open", p, None))
}

/// `mkdirSync(p, { recursive: true })`.
fn fs_mkdirp(p: &str) -> Result<(), Thrown> {
    match fs::metadata(p) {
        Ok(m) if m.is_dir() => return Ok(()),
        Ok(_) => return Err(uv("EEXIST", "mkdir", Some(p), None)),
        Err(_) => {}
    }
    let mut parent = node_path::dirname(p);
    while !exists(&parent) && parent != node_path::dirname(&parent) {
        parent = node_path::dirname(&parent);
    }
    if fs::metadata(&parent).is_ok_and(|m| !m.is_dir()) {
        return Err(uv("ENOTDIR", "mkdir", Some(p), None));
    }
    fs::create_dir_all(p).map_err(|e| io(&e, "mkdir", p, None))
}

/// `rmSync(p, { force: true })`: a folder throws `ERR_FS_EISDIR`, a missing path is fine.
fn fs_rm(p: &str) -> Result<(), Thrown> {
    match fs::symlink_metadata(p) {
        Err(_) => Ok(()),
        Ok(m) if m.is_dir() => Err(Thrown::code(
            "SystemError",
            "ERR_FS_EISDIR",
            Some("rm"),
            format!("Path is a directory: rm returned EISDIR (is a directory) {p}"),
        )),
        Ok(m) => remove_entry(p, &m),
    }
}

/// `rmSync(p, { recursive: true, force: true })`: links go, their targets stay.
fn fs_rm_rf(p: &str) -> Result<(), Thrown> {
    match fs::symlink_metadata(p) {
        Err(_) => Ok(()),
        Ok(m) if m.is_dir() => fs::remove_dir_all(p).map_err(|e| io(&e, "rm", p, None)),
        Ok(m) => remove_entry(p, &m),
    }
}

fn remove_entry(p: &str, m: &fs::Metadata) -> Result<(), Thrown> {
    // A junction is a folder link: it goes with `remove_dir`.
    let r = if m.file_type().is_symlink() {
        fs::remove_dir(p).or_else(|_| fs::remove_file(p))
    } else {
        fs::remove_file(p)
    };
    r.map_err(|e| io(&e, "rm", p, None))
}

/// `renameSync(from, to)`: a file never replaces a folder (`EPERM`).
fn fs_rename(from: &str, to: &str) -> Result<(), Thrown> {
    if fs::metadata(to).is_ok_and(|m| m.is_dir()) {
        return Err(uv("EPERM", "rename", Some(from), Some(to)));
    }
    fs::rename(from, to).map_err(|e| io(&e, "rename", from, Some(to)))
}

/// `cpSync(src, dest, { recursive })`, as Node 24 to 26 run it on Windows: the checks of
/// `cpSyncCheckPaths` (paths named in `\\?\` form), then the copy, which first makes the missing
/// folders above `dest`.
fn fs_cp(src: &str, dest: &str, recursive: bool) -> Result<(), Thrown> {
    let meta = fs::symlink_metadata(src).map_err(|e| io(&e, "lstat", src, None))?;
    let src_dir = meta.is_dir();
    let (ns_src, ns_dest) = (format!("\\\\?\\{src}"), format!("\\\\?\\{dest}"));
    if src_dir && !recursive {
        return Err(Thrown::code(
            "Error",
            "ERR_FS_EISDIR",
            None,
            format!("Recursive option not enabled, cannot copy a directory: {ns_src}\\"),
        ));
    }
    if let Ok(d) = fs::metadata(dest) {
        if src_dir && !d.is_dir() {
            return Err(Thrown::code(
                "Error",
                "ERR_FS_CP_DIR_TO_NON_DIR",
                None,
                format!("Cannot overwrite non-directory {ns_dest} with directory {ns_src}"),
            ));
        }
        if !src_dir && d.is_dir() {
            return Err(Thrown::code(
                "Error",
                "ERR_FS_CP_NON_DIR_TO_DIR",
                None,
                format!("Cannot overwrite directory {ns_dest} with non-directory {ns_src}"),
            ));
        }
    }
    if dest.starts_with(&format!("{src}\\")) {
        return Err(Thrown::code(
            "Error",
            "ERR_FS_CP_EINVAL",
            None,
            format!("Cannot copy {ns_src}\\ to a subdirectory of self {ns_dest}"),
        ));
    }
    // Node ignores a failure here; the copy below then reports it.
    let _ = fs::create_dir_all(node_path::dirname(dest));
    if src_dir {
        copy_tree(src, dest)
    } else {
        fs::copy(src, dest)
            .map(drop)
            .map_err(|e| io(&e, "copyfile", src, Some(dest)))
    }
}

/// A recursive folder copy into a new folder; a link to a folder is copied as that folder, a
/// broken one is skipped (Node's C++ copy follows links).
fn copy_tree(src: &str, dest: &str) -> Result<(), Thrown> {
    fs::create_dir_all(dest).map_err(|e| io(&e, "cp", dest, None))?;
    for entry in fs::read_dir(src).map_err(|e| io(&e, "cp", src, None))? {
        let name = entry.map_err(|e| io(&e, "cp", src, None))?.file_name();
        let name = name.to_string_lossy();
        let (from, to) = (join(&[src, &name]), join(&[dest, &name]));
        match fs::metadata(&from) {
            Ok(m) if m.is_dir() => copy_tree(&from, &to)?,
            Ok(_) => {
                fs::copy(&from, &to).map_err(|e| io(&e, "cp", &to, None))?;
            }
            Err(_) => {}
        }
    }
    Ok(())
}

/// `statSync(p).mtime` as `Date` milliseconds (Node rounds the file time to a millisecond).
fn mtime_ms(m: &fs::Metadata) -> f64 {
    let ms =
        |d: std::time::Duration| d.as_secs() as f64 * 1000.0 + f64::from(d.subsec_nanos()) / 1e6;
    match m.modified().map(|t| t.duration_since(UNIX_EPOCH)) {
        Ok(Ok(d)) => (ms(d) + 0.5).floor(),
        Ok(Err(e)) => (-ms(e.duration()) + 0.5).floor(),
        Err(_) => f64::NAN,
    }
}

// ---------- storage.ts ----------

/// What storage.ts takes from outside the file system.
pub(crate) trait Env {
    /// `Date.now()`, the time `new Date()` holds.
    fn now(&self) -> f64;
    /// `randomBytes(n)`.
    fn random(&self, n: usize) -> Vec<u8>;
    /// `statfsSync(path)`: `[bavail, bsize, blocks]`, or `None` where it throws.
    fn statfs(&self, path: &str) -> Option<[f64; 3]>;
}

const INIT_SCHEMA: &str = "20261213000000_init";

/// `DataPaths` from `dataPaths(root)` (data-dir.ts): the parts storage.ts uses.
#[derive(Clone, Debug)]
pub(crate) struct Paths {
    pub(crate) root: String,
    pub(crate) database_dir: String,
    pub(crate) database_file: String,
    pub(crate) metadata_file: String,
    pub(crate) backups_dir: String,
    pub(crate) manual_dir: String,
    pub(crate) automatic_dir: String,
    pub(crate) attachments_dir: String,
    pub(crate) ai_config_file: String,
    pub(crate) cache_dir: String,
}

impl Paths {
    pub(crate) fn new(root: &str) -> Paths {
        let database_dir = join(&[root, "database"]);
        let backups_dir = join(&[root, "backups"]);
        let settings_dir = join(&[root, "settings"]);
        Paths {
            root: root.into(),
            database_file: join(&[&database_dir, "myday.db"]),
            metadata_file: join(&[&database_dir, "database-metadata.json"]),
            manual_dir: join(&[&backups_dir, "manual"]),
            automatic_dir: join(&[&backups_dir, "automatic"]),
            attachments_dir: join(&[root, "attachments"]),
            ai_config_file: join(&[&settings_dir, "ai-config.json"]),
            cache_dir: join(&[root, "cache"]),
            database_dir,
            backups_dir,
        }
    }
}

/// `JSON.parse(readFileSync(file, 'utf8'))`, `None` where either throws.
fn read_json(file: &str) -> Option<Js> {
    json_parse(&utf8_units(&fs_read(file).ok()?))
}

pub(crate) fn read_database_metadata(paths: &Paths) -> Js {
    if !exists(&paths.metadata_file) {
        return Js::Obj(Vec::new());
    }
    read_json(&paths.metadata_file).unwrap_or(Js::Obj(Vec::new()))
}

pub(crate) fn update_database_metadata(
    paths: &Paths,
    patch: &Js,
    app_version: &[u16],
) -> Result<Js, Thrown> {
    let current = read_database_metadata(paths);
    let mut fields = vec![
        (units("appVersion"), Js::Str(app_version.to_vec())),
        (units("schemaVersion"), Js::Str(units(INIT_SCHEMA))),
    ];
    fields.extend(spread(&current));
    fields.extend(spread(patch));
    let next = object(fields);
    fs_write(&paths.metadata_file, &pretty(&next)?)?;
    Ok(next)
}

pub(crate) fn dir_size(dir: &str) -> Result<f64, Thrown> {
    if !exists(dir) {
        return Ok(0.0);
    }
    let mut total = 0.0;
    let mut stack = vec![dir.to_string()];
    while let Some(current) = stack.pop() {
        for (name, is_dir) in fs_readdir(&current)? {
            let full = join(&[&current, &name]);
            if is_dir {
                stack.push(full);
            } else {
                total += fs_stat(&full)?.len() as f64;
            }
        }
    }
    Ok(total)
}

pub(crate) fn verify_sqlite_file(file: &str) -> bool {
    // The first 16 bytes decoded as UTF-8 start with the 15 ASCII bytes or they do not.
    exists(file)
        && fs::metadata(file).is_ok_and(|m| m.len() >= 100)
        && fs_read(file).is_ok_and(|b| b.starts_with(b"SQLite format 3"))
}

fn schema_version(metadata: &Js) -> Result<Js, Thrown> {
    let v =
        string(get(metadata, "schemaVersion")?).map_or_else(|| units(INIT_SCHEMA), Clone::clone);
    Ok(Js::Str(v))
}

pub(crate) fn get_storage_info(
    paths: &Paths,
    app_version: &[u16],
    env: &impl Env,
) -> Result<Js, Thrown> {
    let metadata = read_database_metadata(paths);
    let (free, total) = match env.statfs(&paths.root) {
        Some([bavail, bsize, blocks]) => (Js::Num(bavail * bsize), Js::Num(blocks * bsize)),
        None => (Js::Null, Js::Null),
    };
    let database = if exists(&paths.database_file) {
        fs_stat(&paths.database_file)?.len() as f64
    } else {
        0.0
    };
    let attachments = dir_size(&paths.attachments_dir)?;
    let backups = dir_size(&paths.backups_dir)?;
    let analytics = dir_size(&join(&[&paths.root, "analytics"]))?;
    let exports = dir_size(&join(&[&paths.root, "exports"]))?;
    let cache = dir_size(&paths.cache_dir)?;
    let time = |key| -> Result<Js, Thrown> {
        Ok(string(get(&metadata, key)?).map_or(Js::Null, |s| Js::Str(s.clone())))
    };
    Ok(obj(vec![
        ("dataDir", Js::Str(units(&paths.root))),
        ("databaseSizeBytes", Js::Num(database)),
        ("attachmentsSizeBytes", Js::Num(attachments)),
        ("backupsSizeBytes", Js::Num(backups)),
        ("analyticsSizeBytes", Js::Num(analytics)),
        ("exportsSizeBytes", Js::Num(exports)),
        ("cacheSizeBytes", Js::Num(cache)),
        (
            "totalSizeBytes",
            Js::Num(database + attachments + backups + analytics + exports + cache),
        ),
        ("diskFreeBytes", free),
        ("diskTotalBytes", total),
        ("lastBackupAt", time("lastBackupAt")?),
        ("lastIntegrityCheckAt", time("lastIntegrityCheckAt")?),
        ("appVersion", Js::Str(app_version.to_vec())),
        ("schemaVersion", schema_version(&metadata)?),
    ]))
}

/// `createBackup`'s options.
pub(crate) struct BackupOpts {
    pub(crate) manual: bool,
    pub(crate) reason: U16,
    pub(crate) app_version: U16,
    pub(crate) has_api_key: bool,
}

/// `createBackup`: the backup folder and its manifest.
pub(crate) fn create_backup(
    paths: &Paths,
    opts: &BackupOpts,
    env: &impl Env,
) -> Result<(String, Js), Thrown> {
    if !exists(&paths.database_file) {
        return Err(Thrown::error(
            "Database file not found; start the app once and try again.",
        ));
    }
    let kind = if opts.manual { "manual" } else { "automatic" };
    let parent = if opts.manual {
        &paths.manual_dir
    } else {
        &paths.automatic_dir
    };
    fs_mkdirp(parent)?;
    let stamp = || iso(env.now()).replace([':', '.'], "-");
    let mut backup = join(&[parent, &format!("myday-{kind}-{}", stamp())]);
    while exists(&backup) {
        let name = format!("myday-{kind}-{}-{}", stamp(), hex(&env.random(2)));
        backup = join(&[parent, &name]);
    }
    let database = join(&[&backup, "database"]);
    fs_mkdirp(&database)?;
    fs_mkdirp(&join(&[&backup, "settings"]))?;
    let db_copy = join(&[&database, "myday.db"]);
    fs_cp(&paths.database_file, &db_copy, false)?;
    for suffix in ["-wal", "-shm"] {
        let sidecar = format!("{}{suffix}", paths.database_file);
        if exists(&sidecar) {
            fs_cp(
                &sidecar,
                &join(&[&database, &format!("myday.db{suffix}")]),
                false,
            )?;
        }
    }
    let copies = [
        (
            &paths.metadata_file,
            join(&[&database, "database-metadata.json"]),
            false,
        ),
        (
            &paths.ai_config_file,
            join(&[&backup, "settings", "ai-config.json"]),
            false,
        ),
        (
            &paths.attachments_dir,
            join(&[&backup, "attachments"]),
            true,
        ),
        (
            &join(&[&paths.root, "analytics"]),
            join(&[&backup, "analytics"]),
            true,
        ),
    ];
    for (src, dest, recursive) in copies {
        if exists(src) {
            fs_cp(src, &dest, recursive)?;
        }
    }
    let metadata = read_database_metadata(paths);
    let created = units(&iso(env.now()));
    let contents = [
        "database/myday.db",
        "database/database-metadata.json",
        "settings/ai-config.json",
        "attachments/",
        "analytics/",
    ];
    let mut fields = vec![
        ("format", Js::Str(units("myday-backup"))),
        ("formatVersion", Js::Num(1.0)),
        ("kind", Js::Str(units(kind))),
        ("reason", Js::Str(opts.reason.clone())),
        ("createdAt", Js::Str(created.clone())),
        ("appVersion", Js::Str(opts.app_version.clone())),
    ];
    fields.push(("schemaVersion", schema_version(&metadata)?));
    fields.push((
        "databaseSha256",
        Js::Str(units(&sha256_hex(&fs_read(&db_copy)?))),
    ));
    fields.push((
        "databaseSizeBytes",
        Js::Num(fs_stat(&db_copy)?.len() as f64),
    ));
    fields.push(("hasApiKey", Js::Bool(opts.has_api_key)));
    let contents = contents.iter().map(|c| Js::Str(units(c))).collect();
    fields.push(("contents", Js::Arr(contents)));
    let manifest = obj(fields);
    fs_write(&join(&[&backup, "manifest.json"]), &pretty(&manifest)?)?;
    let patch = obj(vec![("lastBackupAt", Js::Str(created))]);
    update_database_metadata(paths, &patch, &opts.app_version)?;
    Ok((backup, manifest))
}

/// `resolveBackupPath`: `path.resolve(backupsDir, id)`, which must stay inside `backups/`.
pub(crate) fn resolve_backup_path(paths: &Paths, id: &[u16]) -> Result<U16, Thrown> {
    let cwd = || {
        units(
            &std::env::current_dir()
                .map(|d| d.to_string_lossy().into_owned())
                .unwrap_or_default(),
        )
    };
    let drive_cwd = |device: &[u16]| {
        std::env::var_os(format!("={}", String::from_utf16_lossy(device)))
            .map(|v| units(&v.to_string_lossy()))
    };
    let backups = units(&paths.backups_dir);
    let resolved = np::resolve(&[&backups, id], &cwd, &drive_cwd);
    let root = np::resolve(&[&backups], &cwd, &drive_cwd);
    let inside = resolved.len() > root.len() + 1
        && resolved.starts_with(&root)
        && resolved[root.len()] == u16::from(b'\\');
    if resolved != root && !inside {
        return Err(Thrown::error("Invalid backup path"));
    }
    Ok(resolved)
}

/// One `listBackups` entry; `None` fields are `undefined`.
pub(crate) struct BackupInfo {
    pub(crate) id: String,
    pub(crate) manual: bool,
    pub(crate) created_at: U16,
    pub(crate) app_version: Option<Js>,
    pub(crate) schema_version: Option<Js>,
    pub(crate) size_bytes: f64,
    pub(crate) has_database: bool,
    pub(crate) reason: Option<Js>,
}

impl BackupInfo {
    /// The entry as `JSON.stringify` keeps it.
    pub(crate) fn to_js(&self) -> Js {
        let kind = if self.manual { "manual" } else { "automatic" };
        let mut fields = vec![
            ("id", Some(Js::Str(units(&self.id)))),
            ("kind", Some(Js::Str(units(kind)))),
            ("createdAt", Some(Js::Str(self.created_at.clone()))),
            ("appVersion", self.app_version.clone()),
            ("schemaVersion", self.schema_version.clone()),
            ("sizeBytes", Some(Js::Num(self.size_bytes))),
            ("hasDatabase", Some(Js::Bool(self.has_database))),
            ("reason", self.reason.clone()),
        ];
        obj(fields
            .drain(..)
            .filter_map(|(k, v)| v.map(|v| (k, v)))
            .collect())
    }
}

pub(crate) fn list_backups(paths: &Paths) -> Result<Vec<BackupInfo>, Thrown> {
    let mut out = Vec::new();
    for (manual, parent) in [(true, &paths.manual_dir), (false, &paths.automatic_dir)] {
        if !exists(parent) {
            continue;
        }
        for (name, is_dir) in fs_readdir(parent)? {
            if !is_dir {
                continue;
            }
            let dir = join(&[parent, &name]);
            let manifest_file = join(&[&dir, "manifest.json"]);
            let manifest = if exists(&manifest_file) {
                read_json(&manifest_file).unwrap_or(Js::Obj(Vec::new()))
            } else {
                Js::Obj(Vec::new())
            };
            let created_at = match string(get(&manifest, "createdAt")?) {
                Some(s) => s.clone(),
                None => units(&iso(mtime_ms(&fs_stat(&dir)?))),
            };
            let app_version = get(&manifest, "appVersion")?.cloned();
            let schema_version = get(&manifest, "schemaVersion")?.cloned();
            let size_bytes = dir_size(&dir)?;
            let has_database = exists(&join(&[&dir, "database", "myday.db"]));
            out.push(BackupInfo {
                id: format!("{}/{name}", if manual { "manual" } else { "automatic" }),
                manual,
                created_at,
                app_version,
                schema_version,
                size_bytes,
                has_database,
                reason: get(&manifest, "reason")?.cloned(),
            });
        }
    }
    // `b.createdAt.localeCompare(a.createdAt)`; the sort is stable, as V8's.
    let collator = icu_collator::Collator::try_new(Default::default(), Default::default())
        .map_err(|e| Thrown::error(&format!("collator: {e}")))?;
    out.sort_by(|a, b| collator.compare_utf16(&b.created_at, &a.created_at));
    Ok(out)
}

/// `readBackupManifest`: `Js::Null` when there is none (or it holds `null`).
pub(crate) fn read_backup_manifest(backup_dir: &str) -> Result<Js, Thrown> {
    let manifest_file = join(&[backup_dir, "manifest.json"]);
    if !exists(&manifest_file) {
        return Ok(Js::Null);
    }
    read_json(&manifest_file).ok_or_else(|| {
        Thrown::error("Backup manifest is corrupt (manifest.json could not be parsed).")
    })
}

pub(crate) fn verify_backup_database_against_manifest(
    backup_dir: &str,
    db_src: &str,
) -> Result<(), Thrown> {
    let manifest = read_backup_manifest(backup_dir)?;
    if !truthy(&manifest) {
        return Ok(());
    }
    if let Some(Js::Num(size)) = get(&manifest, "databaseSizeBytes")?
        && size.is_finite()
        && fs_stat(db_src)?.len() as f64 != *size
    {
        return Err(Thrown::error(
            "Backup database size does not match the manifest (backup is corrupted or tampered).",
        ));
    }
    if let Some(sha) = string(get(&manifest, "databaseSha256")?)
        && !trim(sha).is_empty()
    {
        // `expected.toLowerCase()` can equal a hex digest only where it is ASCII.
        let expected = trim(sha);
        let actual = units(&sha256_hex(&fs_read(db_src)?));
        let same = expected.len() == actual.len()
            && expected
                .iter()
                .zip(&actual)
                .all(|(&e, &a)| e < 0x80 && (e as u8).to_ascii_lowercase() == a as u8);
        if !same {
            return Err(Thrown::error(
                "Backup database hash does not match the manifest (backup is corrupted or tampered).",
            ));
        }
    }
    Ok(())
}

pub(crate) fn assert_no_link_entries(root_dir: &str) -> Result<(), Thrown> {
    if !exists(root_dir) {
        return Ok(());
    }
    let mut stack = vec![root_dir.to_string()];
    while let Some(current) = stack.pop() {
        let stats = fs::symlink_metadata(&current).map_err(|e| io(&e, "lstat", &current, None))?;
        if stats.file_type().is_symlink() {
            return Err(Thrown::error(&format!(
                "Backup contains a symbolic link or junction, which is not allowed: {current}"
            )));
        }
        if stats.is_dir() {
            for (name, _) in fs_readdir(&current)? {
                stack.push(join(&[&current, &name]));
            }
        }
    }
    Ok(())
}

/// F-B4: a restored metadata file keeps no `schemaVersion`; one that is not an object goes.
fn drop_schema_version_from_metadata(file: &str) -> Result<(), Thrown> {
    let attempt = || -> Result<(), Thrown> {
        if !exists(file) {
            return Ok(());
        }
        let meta = read_json(file).ok_or_else(|| Thrown::error("parse"))?;
        if let Js::Obj(fields) = &meta {
            let kept = fields.iter().filter(|(k, _)| *k != units("schemaVersion"));
            let meta = Js::Obj(kept.map(|(k, v)| (k.clone(), v.clone())).collect());
            fs_mkdirp(&node_path::dirname(file))?;
            return fs_write(file, &pretty(&meta)?);
        }
        fs_rm(file)
    };
    if attempt().is_err() {
        fs_rm(file)?;
    }
    Ok(())
}

pub(crate) fn restore_from_backup_dir(
    paths: &Paths,
    backup_dir: &str,
    env: &impl Env,
) -> Result<(), Thrown> {
    let db_src = join(&[backup_dir, "database", "myday.db"]);
    if !verify_sqlite_file(&db_src) {
        return Err(Thrown::error(
            "Selected backup does not contain a valid database.",
        ));
    }
    verify_backup_database_against_manifest(backup_dir, &db_src)?;
    let attachments_src = join(&[backup_dir, "attachments"]);
    if exists(&attachments_src) {
        assert_no_link_entries(&attachments_src)?;
    }
    let tmp = join(&[
        &paths.database_dir,
        &format!("restore-{}.tmp", hex(&env.random(4))),
    ]);
    fs_cp(&db_src, &tmp, false)?;
    if !verify_sqlite_file(&tmp) {
        fs_rm(&tmp)?;
        return Err(Thrown::error("Backup database copy failed verification."));
    }
    for suffix in ["-wal", "-shm"] {
        fs_rm(&format!("{}{suffix}", paths.database_file))?;
        let sidecar = format!("{db_src}{suffix}");
        if exists(&sidecar) {
            fs_cp(&sidecar, &format!("{tmp}{suffix}"), false)?;
        }
    }
    fs_rename(&tmp, &paths.database_file)?;
    for suffix in ["-wal", "-shm"] {
        if exists(&format!("{tmp}{suffix}")) {
            fs_rename(
                &format!("{tmp}{suffix}"),
                &format!("{}{suffix}", paths.database_file),
            )?;
        }
    }
    let meta_src = join(&[backup_dir, "database", "database-metadata.json"]);
    if exists(&meta_src) {
        fs_cp(&meta_src, &paths.metadata_file, false)?;
    }
    drop_schema_version_from_metadata(&paths.metadata_file)?;
    if exists(&attachments_src) {
        fs_rm_rf(&paths.attachments_dir)?;
        fs_cp(&attachments_src, &paths.attachments_dir, true)?;
    }
    let ai_src = join(&[backup_dir, "settings", "ai-config.json"]);
    if exists(&ai_src) {
        fs_cp(&ai_src, &paths.ai_config_file, false)?;
    }
    Ok(())
}

pub(crate) fn prune_automatic_backups(paths: &Paths, retention_count: f64) -> Result<f64, Thrown> {
    if !retention_count.is_finite() || retention_count < 1.0 {
        return Ok(0.0);
    }
    let automatic: Vec<BackupInfo> = list_backups(paths)?
        .into_iter()
        .filter(|b| !b.manual)
        .collect();
    let mut removed = 0.0;
    // `slice(retentionCount)` truncates it.
    for old in automatic
        .iter()
        .skip(retention_count.trunc().min(usize::MAX as f64) as usize)
    {
        let dir = String::from_utf16_lossy(&resolve_backup_path(paths, &units(&old.id))?);
        fs_rm_rf(&dir)?;
        removed += 1.0;
    }
    Ok(removed)
}

// ---------- the bridge: one call on a scenario, as storage.bridge.ts runs it ----------

const INVALID: &str = "TypeError: invalid scenario";
const MAX_TIME: f64 = 8.64e15;
const MAX_MTIME: f64 = 4_294_967_295_999.0;
const DEFAULT_MTIME: f64 = 1_700_000_000_000.0;

/// The shim's clock, counting `randomBytes` and fixed disk numbers.
struct Fixed {
    now: f64,
    disk: Option<[f64; 3]>,
    calls: Cell<u8>,
}

impl Env for Fixed {
    fn now(&self) -> f64 {
        self.now
    }
    fn random(&self, n: usize) -> Vec<u8> {
        self.calls.set(self.calls.get().wrapping_add(1));
        vec![self.calls.get(); n]
    }
    fn statfs(&self, _: &str) -> Option<[f64; 3]> {
        self.disk
    }
}

enum Entry {
    File(String, Vec<u8>),
    Dir(String, f64),
    Link(String, String),
}

fn path_of(e: &Entry) -> &str {
    match e {
        Entry::File(p, _) | Entry::Dir(p, _) | Entry::Link(p, _) => p,
    }
}

fn int_in(v: Option<&Js>, min: f64, max: f64) -> Option<f64> {
    match v {
        Some(Js::Num(n)) if n.fract() == 0.0 && *n >= min && *n <= max => Some(*n),
        _ => None,
    }
}

fn only(v: &Js, keys: &[&str]) -> bool {
    matches!(v, Js::Obj(f) if f.iter().all(|(k, _)| keys.iter().any(|w| units(w) == *k)))
}

/// A relative path of the scenario (`checkPath`); `""` only where `root` allows it.
fn check_path(p: Option<&Js>, root: bool) -> Option<String> {
    let p = String::from_utf16(string(p)?).ok()?;
    if p.is_empty() {
        return root.then_some(p);
    }
    let names: Vec<&str> = p.split('/').collect();
    if p.len() > 100 || names.len() > 6 {
        return None;
    }
    for name in &names {
        let b = name.as_bytes();
        let allowed = |c: &u8| c.is_ascii_alphanumeric() || b"._-".contains(c);
        let edge = |c: &u8| c.is_ascii_alphanumeric() || b"_-".contains(c);
        let device = name.split('.').next().unwrap_or("").to_ascii_lowercase();
        let reserved = ["con", "prn", "aux", "nul"].contains(&device.as_str())
            || (device.len() == 4
                && (device.starts_with("com") || device.starts_with("lpt"))
                && device.as_bytes()[3].is_ascii_digit());
        if b.is_empty() || b.len() > 48 || !b.iter().all(allowed) || reserved {
            return None;
        }
        if !edge(&b[0]) || !edge(&b[b.len() - 1]) {
            return None;
        }
    }
    Some(p)
}

fn under(p: &str, parent: &str) -> bool {
    let (p, parent) = (p.to_ascii_lowercase(), parent.to_ascii_lowercase());
    p == parent || p.starts_with(&format!("{parent}/"))
}

fn check_tree(tree: Option<&Js>) -> Option<Vec<Entry>> {
    let Some(Js::Arr(items)) = tree else {
        return None;
    };
    if items.len() > 200 {
        return None;
    }
    let (mut out, mut seen) = (Vec::new(), Vec::new());
    for e in items {
        if !matches!(e, Js::Obj(_)) {
            return None;
        }
        let p = check_path(get(e, "path").ok()?, false)?;
        if seen.contains(&p.to_ascii_lowercase()) {
            return None;
        }
        seen.push(p.to_ascii_lowercase());
        let field = |k| get(e, k).ok().flatten();
        out.push(
            if let (Some(t), true) = (string(field("text")), only(e, &["path", "text"])) {
                Entry::File(p, String::from_utf16_lossy(t).into_bytes())
            } else if let (Some(t), true) = (string(field("base64")), only(e, &["path", "base64"]))
            {
                Entry::File(p, base64_decode(t))
            } else if field("dir") == Some(&Js::Bool(true)) && only(e, &["path", "dir", "mtime"]) {
                let mtime = match field("mtime") {
                    None => DEFAULT_MTIME,
                    m => int_in(m, 0.0, MAX_MTIME)?,
                };
                Entry::Dir(p, mtime)
            } else if string(field("link")).is_some() && only(e, &["path", "link"]) {
                let to = check_path(field("link"), false)?;
                let lower = p.to_ascii_lowercase();
                let names: Vec<&str> = lower.split('/').collect();
                let in_backup = names.len() >= 3
                    && names[0] == "backups"
                    && (names[1] == "manual" || names[1] == "automatic");
                if !in_backup || (names.len() > 3 && ["database", "settings"].contains(&names[3])) {
                    return None;
                }
                Entry::Link(p, to)
            } else {
                return None;
            },
        );
    }
    let leaves: Vec<&str> = out
        .iter()
        .filter(|e| !matches!(e, Entry::Dir(..)))
        .map(path_of)
        .collect();
    for e in &out {
        let p = path_of(e);
        if leaves.iter().any(|leaf| *leaf != p && under(p, leaf)) {
            return None;
        }
        if let Entry::Link(p, to) = e
            && (leaves.iter().any(|leaf| under(to, leaf)) || under(to, p))
        {
            return None;
        }
    }
    Some(out)
}

/// `Buffer.from(text, 'base64')`: standard and URL-safe letters, others skipped, `=` ends it.
fn base64_decode(text: &[u16]) -> Vec<u8> {
    let (mut out, mut bits, mut n) = (Vec::new(), 0u32, 0);
    for &c in text {
        let v = match c {
            0x41..=0x5A => c - 0x41,
            0x61..=0x7A => c - 0x61 + 26,
            0x30..=0x39 => c - 0x30 + 52,
            0x2B | 0x2D => 62,
            0x2F | 0x5F => 63,
            0x3D => break,
            _ => continue,
        };
        bits = (bits << 6) | u32::from(v);
        n += 6;
        if n >= 8 {
            n -= 8;
            out.push((bits >> n) as u8);
        }
    }
    out
}

/// The call (`checkCall`): its name and arguments, or `None` for an invalid scenario.
fn check_call(call: Option<&Js>) -> Option<(String, &Js)> {
    let c = call?;
    let name = String::from_utf16(string(get(c, "fn").ok()?)?).ok()?;
    let has = |keys: &[&str]| {
        let all: Vec<&str> = [&["fn"][..], keys].concat();
        only(c, &all) && keys.iter().all(|k| get(c, k).ok().flatten().is_some())
    };
    let field = |k| get(c, k).ok().flatten();
    let path_ok = |k| check_path(field(k), true).is_some();
    let ok = match name.as_str() {
        "readDatabaseMetadata" | "listBackups" => has(&[]),
        "updateDatabaseMetadata" => {
            has(&["patch", "appVersion"])
                && matches!(field("patch"), Some(Js::Obj(_)))
                && string(field("appVersion")).is_some()
        }
        "dirSize" => has(&["dir"]) && path_ok("dir"),
        "verifySqliteFile" => has(&["file"]) && path_ok("file"),
        "getStorageInfo" => has(&["appVersion"]) && string(field("appVersion")).is_some(),
        "createBackup" => {
            only(c, &["fn", "kind", "reason", "appVersion", "hasApiKey"])
                && matches!(string(field("kind")), Some(k) if *k == units("manual") || *k == units("automatic"))
                && string(field("reason")).is_some()
                && string(field("appVersion")).is_some()
        }
        "resolveBackupPath" => has(&["id"]) && string(field("id")).is_some(),
        "readBackupManifest" | "assertNoLinkEntries" | "restoreFromBackupDir" => {
            has(&["dir"]) && path_ok("dir")
        }
        "verifyBackupDatabaseAgainstManifest" => {
            has(&["dir", "db"]) && path_ok("dir") && path_ok("db")
        }
        "pruneAutomaticBackups" => {
            has(&["retentionCount"]) && matches!(field("retentionCount"), Some(Js::Num(_)))
        }
        _ => false,
    };
    ok.then_some((name, c))
}

/// Builds the scenario's tree under `root` (`build` in the shim).
fn build(root: &str, tree: &[Entry]) -> Result<(), String> {
    let at = |rel: &str| join(&[root, &rel.replace('/', "\\")]);
    let mut dirs: Vec<(String, f64)> = Vec::new();
    let set = |dirs: &mut Vec<(String, f64)>, rel: &str, mtime: Option<f64>| match dirs
        .iter_mut()
        .find(|(p, _)| p == rel)
    {
        Some(d) => d.1 = mtime.unwrap_or(d.1),
        None => dirs.push((rel.to_string(), mtime.unwrap_or(DEFAULT_MTIME))),
    };
    let err = |e: std::io::Error| e.to_string();
    for e in tree {
        let rel = path_of(e);
        let names: Vec<&str> = rel.split('/').collect();
        for i in 1..names.len() {
            set(&mut dirs, &names[..i].join("/"), None);
        }
        fs::create_dir_all(node_path::dirname(&at(rel))).map_err(err)?;
        match e {
            Entry::File(p, bytes) => fs::write(at(p), bytes).map_err(err)?,
            Entry::Dir(p, mtime) => {
                fs::create_dir_all(at(p)).map_err(err)?;
                set(&mut dirs, p, Some(*mtime));
            }
            Entry::Link(..) => {}
        }
    }
    for e in tree {
        if let Entry::Link(p, to) = e {
            junction(&at(p), &at(to)).map_err(err)?;
        }
    }
    // Deepest first, so setting a folder's time does not change its parent's.
    dirs.sort_by_key(|(p, _)| std::cmp::Reverse(p.split('/').count()));
    for (rel, mtime) in dirs {
        let time = UNIX_EPOCH + std::time::Duration::from_millis(mtime as u64);
        set_mtime(&at(&rel), time).map_err(err)?;
    }
    Ok(())
}

/// `symlinkSync(target, path, 'junction')`: a mount point to an absolute folder path, as libuv
/// makes it (substitute name `\??\target`, print name `target`).
#[cfg(windows)]
fn junction(path: &str, target: &str) -> std::io::Result<()> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    fs::create_dir(path)?;
    let wide = |s: &str| -> Vec<u8> { s.encode_utf16().flat_map(u16::to_le_bytes).collect() };
    let (sub, print) = (wide(&format!("\\??\\{target}")), wide(target));
    let names = [&sub[..], &[0, 0], &print, &[0, 0]].concat();
    // REPARSE_DATA_BUFFER for IO_REPARSE_TAG_MOUNT_POINT.
    let mut buf = 0xA000_0003u32.to_le_bytes().to_vec();
    for n in [names.len() + 8, 0, 0, sub.len(), sub.len() + 2, print.len()] {
        buf.extend((n as u16).to_le_bytes());
    }
    buf.extend(names);
    // GENERIC_WRITE; FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT.
    let dir = fs::OpenOptions::new()
        .access_mode(0x4000_0000)
        .custom_flags(0x0220_0000)
        .open(path)?;
    let mut returned = 0u32;
    // SAFETY: `dir` is an open handle that outlives the call; `buf` is a complete
    // REPARSE_DATA_BUFFER of the length passed; there is no output buffer and no OVERLAPPED.
    let ok = unsafe {
        windows_sys::Win32::System::IO::DeviceIoControl(
            dir.as_raw_handle(),
            0x0009_00A4, // FSCTL_SET_REPARSE_POINT
            buf.as_ptr().cast(),
            buf.len() as u32,
            std::ptr::null_mut(),
            0,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn junction(_: &str, _: &str) -> std::io::Result<()> {
    Err(std::io::ErrorKind::Unsupported.into())
}

fn set_mtime(dir: &str, time: std::time::SystemTime) -> std::io::Result<()> {
    let mut open = fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_WRITE_ATTRIBUTES on a folder, which needs FILE_FLAG_BACKUP_SEMANTICS to open.
        open.access_mode(0x100).custom_flags(0x0200_0000);
    }
    #[cfg(not(windows))]
    open.read(true);
    let times = fs::FileTimes::new().set_accessed(time).set_modified(time);
    open.open(dir)?.set_times(times)
}

/// The folder's entries afterwards, sorted by path (`snapshot` in the shim).
fn snapshot(root: &str, hide: &dyn Fn(&str) -> String) -> Result<Vec<Value>, String> {
    let mut out: Vec<(String, Value)> = Vec::new();
    let mut stack = vec![(root.to_string(), String::new())];
    while let Some((dir, rel)) = stack.pop() {
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let r = if rel.is_empty() {
                name.clone()
            } else {
                format!("{rel}/{name}")
            };
            let full = join(&[&dir, &name]);
            let kind = entry.file_type().map_err(|e| e.to_string())?;
            let item = if kind.is_symlink() {
                let target = fs::read_link(&full).map_err(|e| e.to_string())?;
                let target = target.to_string_lossy();
                // Node shows a junction's target without the NT prefix.
                let target = target
                    .strip_prefix("\\??\\")
                    .or_else(|| target.strip_prefix("\\\\?\\"))
                    .unwrap_or(&target);
                json!({"path": r, "link": hide(target)})
            } else if kind.is_dir() {
                stack.push((full, r.clone()));
                json!({"path": r, "dir": true})
            } else {
                let bytes = fs::read(&full).map_err(|e| e.to_string())?;
                json!({"path": r, "base64": STANDARD.encode(bytes)})
            };
            out.push((r, item));
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(out.into_iter().map(|(_, v)| v).collect())
}

/// A result as the shim returns it: `JSON.parse(JSON.stringify(x))` with the folder hidden.
fn to_value(value: &Js, root: &[u16]) -> Value {
    match value {
        Js::Null => Value::Null,
        Js::Bool(b) => Value::Bool(*b),
        Js::Num(n) if !n.is_finite() => Value::Null,
        Js::Num(n) => js::number(if *n == 0.0 { 0.0 } else { *n }),
        Js::Str(s) => js::utf16_string(&replace(s, root, &units("<root>"))),
        Js::Arr(items) => Value::Array(items.iter().map(|v| to_value(v, root)).collect()),
        Js::Obj(fields) => Value::Object(
            fields
                .iter()
                .map(|(k, v)| (String::from_utf16_lossy(k), to_value(v, root)))
                .collect(),
        ),
    }
}

/// `text.split(what).join(with)` on UTF-16.
fn replace(text: &[u16], what: &[u16], with: &[u16]) -> U16 {
    let (mut out, mut i) = (Vec::new(), 0);
    while i < text.len() {
        if !what.is_empty() && text[i..].starts_with(what) {
            out.extend_from_slice(with);
            i += what.len();
        } else {
            out.push(text[i]);
            i += 1;
        }
    }
    out
}

fn run(paths: &Paths, root: &str, name: &str, c: &Js, env: &Fixed) -> Result<Js, Thrown> {
    let field = |k| get(c, k).ok().flatten();
    let text = |k| string(field(k)).cloned().unwrap_or_default();
    let at = |k| {
        let rel = String::from_utf16_lossy(&text(k));
        if rel.is_empty() {
            root.to_string()
        } else {
            join(&[root, &rel.replace('/', "\\")])
        }
    };
    Ok(match name {
        "readDatabaseMetadata" => read_database_metadata(paths),
        "updateDatabaseMetadata" => update_database_metadata(
            paths,
            field("patch").unwrap_or(&Js::Null),
            &text("appVersion"),
        )?,
        "dirSize" => Js::Num(dir_size(&at("dir"))?),
        "verifySqliteFile" => Js::Bool(verify_sqlite_file(&at("file"))),
        "getStorageInfo" => get_storage_info(paths, &text("appVersion"), env)?,
        "createBackup" => {
            let opts = BackupOpts {
                manual: text("kind") == units("manual"),
                reason: text("reason"),
                app_version: text("appVersion"),
                has_api_key: field("hasApiKey").is_some_and(truthy),
            };
            let (dir, manifest) = create_backup(paths, &opts, env)?;
            obj(vec![
                ("backupDir", Js::Str(units(&dir))),
                ("manifest", manifest),
            ])
        }
        "resolveBackupPath" => Js::Str(resolve_backup_path(paths, &text("id"))?),
        "listBackups" => Js::Arr(list_backups(paths)?.iter().map(BackupInfo::to_js).collect()),
        "readBackupManifest" => read_backup_manifest(&at("dir"))?,
        "verifyBackupDatabaseAgainstManifest" => {
            verify_backup_database_against_manifest(&at("dir"), &at("db"))?;
            Js::Null
        }
        "assertNoLinkEntries" => {
            assert_no_link_entries(&at("dir"))?;
            Js::Null
        }
        "restoreFromBackupDir" => {
            restore_from_backup_dir(paths, &at("dir"), env)?;
            Js::Null
        }
        _ => {
            let n = match field("retentionCount") {
                Some(Js::Num(n)) => *n,
                _ => f64::NAN,
            };
            Js::Num(prune_automatic_backups(paths, n)?)
        }
    })
}

/// Port of `storageOnce`.
pub fn storage_once(input: String) -> Result<serde_json::Value, String> {
    let s = json_parse(&units(&input)).ok_or(INVALID)?;
    if !matches!(s, Js::Obj(_)) || !only(&s, &["now", "disk", "tree", "call"]) {
        return Err(INVALID.into());
    }
    let field = |k| get(&s, k).ok().flatten();
    let now = int_in(field("now"), -MAX_TIME, MAX_TIME).ok_or(INVALID)?;
    let disk = match field("disk") {
        None => None,
        Some(d) => {
            if !matches!(d, Js::Obj(_)) || !only(d, &["bavail", "bsize", "blocks"]) {
                return Err(INVALID.into());
            }
            let n = |k| int_in(get(d, k).ok().flatten(), 0.0, 9_007_199_254_740_991.0);
            Some([
                n("bavail").ok_or(INVALID)?,
                n("bsize").ok_or(INVALID)?,
                n("blocks").ok_or(INVALID)?,
            ])
        }
    };
    let tree = check_tree(field("tree")).ok_or(INVALID)?;
    let (name, call) = check_call(field("call")).ok_or(INVALID)?;
    let env = Fixed {
        now,
        disk,
        calls: Cell::new(0),
    };
    let base = std::env::temp_dir().join(format!(
        "myday-storage-bridge-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos())
    ));
    let root = join(&[&base.to_string_lossy(), "data"]);
    let result = (|| {
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        build(&root, &tree)?;
        let root16 = units(&root);
        let hide = |text: &str| text.replace(&root, "<root>");
        let paths = Paths::new(&root);
        let mut out = Map::new();
        match run(&paths, &root, &name, call, &env) {
            Ok(v) => {
                out.insert("result".into(), to_value(&v, &root16));
            }
            Err(t) => {
                let mut e = Map::new();
                e.insert("name".into(), json!(t.name));
                e.insert("message".into(), json!(hide(&t.message)));
                if let Some(code) = t.code {
                    e.insert("code".into(), json!(code));
                }
                if let Some(syscall) = t.syscall {
                    e.insert("syscall".into(), json!(syscall));
                }
                out.insert("error".into(), Value::Object(e));
            }
        }
        out.insert("tree".into(), Value::Array(snapshot(&root, &hide)?));
        Ok(Value::Object(out))
    })();
    let _ = fs::remove_dir_all(&base);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_strings_follow_js() {
        assert_eq!(iso(0.0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso(1_700_000_000_123.0), "2023-11-14T22:13:20.123Z");
        assert_eq!(iso(-1.0), "1969-12-31T23:59:59.999Z");
        assert_eq!(iso(8.64e15), "+275760-09-13T00:00:00.000Z");
        assert_eq!(iso(-8.64e15), "-271821-04-20T00:00:00.000Z");
        assert_eq!(iso(-62_198_755_200_000.0), "-000001-01-01T00:00:00.000Z");
        assert_eq!(trim(&units("\u{feff} a \u{3000}")), units("a"));
        assert_eq!(trim(&units("\u{85}a")), units("\u{85}a"));
        assert_eq!(spread(&Js::Str(units("ab"))).len(), 2);
    }

    #[test]
    fn json_round_trips_in_v8_order() {
        let v =
            json_parse(&units(r#"{"b":1,"2":[true,null],"a":"x","1":{},"b":3}"#)).expect("parse");
        assert_eq!(
            json_stringify(&v, 0).expect("stringify"),
            r#"{"1":{},"2":[true,null],"b":3,"a":"x"}"#
        );
        assert_eq!(json_parse(&units("01")), None);
        assert_eq!(json_parse(&units("[1,]")), None);
        let deep = format!("{}{}", "[".repeat(5000), "]".repeat(5000));
        let deep = json_parse(&units(&deep)).expect("deep");
        assert!(json_stringify(&deep, 2).is_err());
        assert!(json_stringify(&deep, 0).is_ok());
    }
}
