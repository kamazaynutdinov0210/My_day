//! The Rust port of `apps/desktop/src/secure-config.ts` (`saveSecureSecrets`,
//! `loadOrCreateSecureSecrets`, `maskApiKey`), through the bridge shim
//! `apps/desktop/src/secure-config.bridge.ts`.
//!
//! The logic is generic over `Effects`: the two files under `settings/`, the Electron keystore
//! (`safeStorage`), `randomBytes` and `console.error`. The bridge runs it on `Mem`, the same
//! fake keystore and counting `randomBytes` as the shim; `rust/app` gives the real ones.
//!
//! JS semantics kept: values are what `JSON.parse` builds (UTF-16 strings, V8 key order: array
//! indexes ascending, then creation order), its `SyntaxError` texts, `{ aiApiKey: '', ...x }`
//! on any JSON value, `??` and truthiness, `Buffer.from(payload, 'base64')` on any value, and
//! `JSON.stringify` (with and without indent).

#![forbid(unsafe_code)]

use crate::js;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Map, Value, json};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;

pub(crate) type U16 = Vec<u16>;

pub(crate) fn units(text: &str) -> U16 {
    text.encode_utf16().collect()
}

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

/// `value[key]` for a key no prototype has; `None` is `undefined`. Reading from `null` throws.
fn get<'a>(value: &'a Js, key: &str) -> Result<Option<&'a Js>, Thrown> {
    let name = units(key);
    match value {
        Js::Null => Err(Thrown::Type(format!(
            "Cannot read properties of null (reading '{key}')"
        ))),
        Js::Obj(fields) => Ok(fields.iter().find(|(k, _)| *k == name).map(|(_, v)| v)),
        _ => Ok(None),
    }
}

fn truthy(value: Option<&Js>) -> bool {
    match value {
        None | Some(Js::Null) => false,
        Some(Js::Bool(b)) => *b,
        Some(Js::Num(n)) => *n != 0.0 && !n.is_nan(),
        Some(Js::Str(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

// ---------- JSON.parse with V8's SyntaxError texts ----------

const EOS: &str = "Unexpected end of JSON input";
const AFTER_JSON: &str = "Unexpected non-whitespace character after JSON";

struct Parser<'a> {
    s: &'a [u16],
    i: usize,
}

fn digit(c: Option<u16>) -> bool {
    matches!(c, Some(0x30..=0x39))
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
        while digit(self.peek()) {
            self.i += 1;
        }
        self.i > start
    }

    /// `<what> in JSON at position P (line L column C)`; `\r\n`, `\r` and `\n` end a line.
    fn at(&self, what: &str) -> U16 {
        let (mut line, mut start, mut j) = (1, 0, 0);
        while j < self.i {
            j += usize::from(self.s[j] == 0x0D && j + 1 < self.i && self.s[j + 1] == 0x0A);
            if matches!(self.s[j], 0x0A | 0x0D) {
                line += 1;
                start = j + 1;
            }
            j += 1;
        }
        // Every message but the one after the value names JSON first.
        let what = if what == AFTER_JSON {
            what.to_string()
        } else {
            format!("{what} in JSON")
        };
        units(&format!(
            "{what} at position {} (line {line} column {})",
            self.i,
            self.i - start + 1
        ))
    }

    /// V8's message for the token at the cursor.
    fn unexpected(&self) -> U16 {
        let (src, p) = (self.s, self.i);
        let Some(c) = self.peek() else {
            return units(EOS);
        };
        if c == 0x2D || digit(Some(c)) {
            return self.at("Unexpected number");
        }
        if c == 0x22 {
            return self.at("Unexpected string");
        }
        if ["NaN", "Infinity", "undefined", "[object Object]"]
            .map(units)
            .contains(&src.to_vec())
        {
            return [units("\""), src.to_vec(), units("\" is not valid JSON")].concat();
        }
        // The source, or 10 characters each side of the token when it is 21 or longer.
        let (open, body, close) = match src.len() {
            n if n < 21 => ("\"", src, "\""),
            _ if p < 10 => ("\"", &src[..p + 10], "\"..."),
            n if p < n - 10 => ("...\"", &src[p - 10..p + 10], "\"..."),
            _ => ("...\"", &src[p - 10..], "\""),
        };
        let head = units(&format!("', {open}"));
        [
            units("Unexpected token '"),
            vec![c],
            head,
            body.to_vec(),
            units(&format!("{close} is not valid JSON")),
        ]
        .concat()
    }

    fn number(&mut self) -> Result<Js, U16> {
        let start = self.i;
        if self.eat(b'-') && !digit(self.peek()) {
            return Err(self.at("No number after minus sign"));
        }
        if self.eat(b'0') && digit(self.peek()) {
            return Err(self.at("Unexpected number"));
        }
        self.digits();
        if self.eat(b'.') && !self.digits() {
            return Err(self.at("Unterminated fractional number"));
        }
        if self.eat(b'e') || self.eat(b'E') {
            let _ = self.eat(b'+') || self.eat(b'-');
            if !self.digits() {
                return Err(self.at("Exponent part is missing a number"));
            }
        }
        // INFALLIBLE: the text is a JSON number, which Rust parses (rounding like JS).
        Ok(Js::Num(
            String::from_utf16_lossy(&self.s[start..self.i])
                .parse()
                .unwrap_or(f64::NAN),
        ))
    }

    fn hex4(&mut self) -> Result<u16, U16> {
        let mut code = 0;
        for _ in 0..4 {
            self.i += 1;
            let d = self
                .peek()
                .and_then(|d| char::from_u32(d.into())?.to_digit(16));
            code = code * 16 + d.ok_or_else(|| self.at("Bad Unicode escape"))? as u16;
        }
        Ok(code)
    }

    /// A string at the cursor (an opening `"`).
    fn string(&mut self) -> Result<U16, U16> {
        let simple = [
            (b'"', 0x22),
            (b'\\', 0x5C),
            (b'/', 0x2F),
            (b'b', 8),
            (b'f', 0x0C),
            (b'n', 0x0A),
            (b'r', 0x0D),
            (b't', 9),
        ];
        let mut out = Vec::new();
        loop {
            self.i += 1;
            let Some(c) = self.peek() else {
                return Err(self.at("Unterminated string"));
            };
            match c {
                0x22 => {
                    self.i += 1;
                    return Ok(out);
                }
                0x00..=0x1F => return Err(self.at("Bad control character in string literal")),
                0x5C => {
                    self.i += 1;
                    let e = self.peek().ok_or_else(|| units(EOS))?;
                    match simple.iter().find(|(k, _)| u16::from(*k) == e) {
                        Some(&(_, v)) => out.push(v),
                        None if e == 0x75 => out.push(self.hex4()?),
                        // V8 classes an escaped character only up to U+00FF.
                        None if e > 0xFF => return Err(self.unexpected()),
                        None => return Err(self.at("Bad escaped character")),
                    }
                }
                _ => out.push(c),
            }
        }
    }

    fn literal(&mut self, word: &str, value: Js) -> Result<Js, U16> {
        for w in units(word) {
            match self.peek() {
                None => return Err(units(EOS)),
                Some(c) if c != w => return Err(self.unexpected()),
                _ => self.i += 1,
            }
        }
        Ok(value)
    }

    fn property(&mut self, missing: &str) -> Result<U16, U16> {
        if self.peek() != Some(0x22) {
            return Err(self.at(missing));
        }
        let key = self.string()?;
        self.ws();
        if !self.eat(b':') {
            return Err(self.at("Expected ':' after property name"));
        }
        Ok(key)
    }
}

/// `JSON.parse(text)`, or the `SyntaxError` message it throws. Iterative: any depth.
pub(crate) fn json_parse(text: &[u16]) -> Result<Js, U16> {
    enum Frame {
        Arr(Vec<Js>),
        Obj(Vec<(U16, Js)>, U16),
    }
    let mut p = Parser { s: text, i: 0 };
    let mut stack: Vec<Frame> = Vec::new();
    loop {
        p.ws();
        let mut value = match p.peek() {
            Some(0x7B) => {
                p.i += 1;
                p.ws();
                if !p.eat(b'}') {
                    stack.push(Frame::Obj(
                        Vec::new(),
                        p.property("Expected property name or '}'")?,
                    ));
                    continue;
                }
                Js::Obj(Vec::new())
            }
            Some(0x5B) => {
                p.i += 1;
                p.ws();
                if !p.eat(b']') {
                    stack.push(Frame::Arr(Vec::new()));
                    continue;
                }
                Js::Arr(Vec::new())
            }
            Some(0x22) => Js::Str(p.string()?),
            Some(0x2D | 0x30..=0x39) => p.number()?,
            Some(0x74) => p.literal("true", Js::Bool(true))?,
            Some(0x66) => p.literal("false", Js::Bool(false))?,
            Some(0x6E) => p.literal("null", Js::Null)?,
            _ => return Err(p.unexpected()),
        };
        loop {
            p.ws();
            value = match stack.last_mut() {
                None if p.i == text.len() => return Ok(value),
                None => return Err(p.at(AFTER_JSON)),
                Some(Frame::Arr(items)) => {
                    items.push(value);
                    if p.eat(b',') {
                        break;
                    }
                    if !p.eat(b']') {
                        return Err(p.at("Expected ',' or ']' after array element"));
                    }
                    Js::Arr(std::mem::take(items))
                }
                Some(Frame::Obj(fields, key)) => {
                    fields.push((std::mem::take(key), value));
                    if p.eat(b',') {
                        p.ws();
                        *key = p.property("Expected double-quoted property name")?;
                        break;
                    }
                    if !p.eat(b'}') {
                        return Err(p.at("Expected ',' or '}' after property value"));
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
/// stack in `JSON.stringify` with an indent: `RangeError`. Compact output has no such limit there.
/// Measured on Electron 45.7.0; Node 26 stops earlier (2955 arrays, 1552 objects).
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
            Js::Null => (' ', ' ', Vec::new()),
            Js::Bool(b) => {
                out.push_str(if *b { "true" } else { "false" });
                continue;
            }
            Js::Num(n) if n.is_finite() => {
                out.push_str(&js::number_to_string(*n));
                continue;
            }
            Js::Num(_) => (' ', ' ', Vec::new()),
            Js::Str(s) => {
                quote(s, &mut out);
                continue;
            }
            Js::Arr(items) => ('[', ']', items.iter().map(|v| (None, v)).collect()),
            Js::Obj(fields) => ('{', '}', fields.iter().map(|(k, v)| (Some(k), v)).collect()),
        };
        if open == ' ' {
            out.push_str("null");
            continue;
        }
        if indent > 0 && depth >= INDENT_DEPTH_LIMIT {
            return Err(Thrown::Range("Maximum call stack size exceeded".into()));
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

// ---------- Buffer.from ----------

/// `Buffer.from(text, 'base64')`: standard and URL-safe letters, others skipped, `=` ends it.
pub(crate) fn base64_decode(text: &[u16]) -> Vec<u8> {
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

/// JS `ToString` of a value inside an array (`Array.prototype.join` rules), with a loop: nested
/// arrays join their items with commas, `null` is empty.
fn to_js_string(value: &Js) -> U16 {
    let mut out = Vec::new();
    let mut stack = vec![(std::slice::from_ref(value).iter(), true)];
    while let Some((items, first)) = stack.last_mut() {
        let Some(item) = items.next() else {
            stack.pop();
            continue;
        };
        if !std::mem::replace(first, false) {
            out.push(0x2C);
        }
        match item {
            Js::Arr(inner) => stack.push((inner.iter(), true)),
            Js::Null => {}
            Js::Bool(b) => out.extend(units(if *b { "true" } else { "false" })),
            Js::Num(n) => out.extend(units(&js::number_to_string(*n))),
            Js::Str(s) => out.extend_from_slice(s),
            Js::Obj(_) => out.extend(units("[object Object]")),
        }
    }
    out
}

/// JS `ToNumber` of a string.
fn string_to_number(s: &[u16]) -> f64 {
    let text = String::from_utf16_lossy(s);
    // JS white space and line terminators: Unicode's, less U+0085, plus U+FEFF.
    let t = text.trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}');
    let radix = match t.get(..2) {
        Some("0x" | "0X") => 16,
        Some("0o" | "0O") => 8,
        Some("0b" | "0B") => 2,
        _ => 10,
    };
    if radix != 10 {
        // Exact, then rounded once, as JS does. A value past u128 saturates: JS's is then a
        // multiple of 256 or Infinity too, which is all `to_uint8`, the only caller, keeps.
        let value = t[2..].chars().try_fold(0u128, |acc, c| {
            let d = u128::from(c.to_digit(radix)?);
            Some(acc.saturating_mul(u128::from(radix)).saturating_add(d))
        });
        return value.filter(|_| t.len() > 2).map_or(f64::NAN, |v| v as f64);
    }
    match t.trim_start_matches(['+', '-']) {
        "" if t.is_empty() => 0.0,
        "Infinity" if t.len() <= 9 => f64::INFINITY * if t.starts_with('-') { -1.0 } else { 1.0 },
        rest if rest
            .bytes()
            .all(|b| b.is_ascii_digit() || b"+-.eE".contains(&b)) =>
        {
            t.parse().unwrap_or(f64::NAN)
        }
        _ => f64::NAN,
    }
}

/// A typed-array store of a value: `ToNumber`, then modulo 256.
fn to_uint8(value: Option<&Js>) -> u8 {
    let n = match value {
        None => f64::NAN,
        Some(Js::Num(n)) => *n,
        Some(Js::Bool(b)) => f64::from(u8::from(*b)),
        Some(Js::Null) => 0.0,
        Some(v) => string_to_number(&to_js_string(v)),
    };
    if n.is_finite() {
        n.trunc().rem_euclid(256.0) as u8
    } else {
        0
    }
}

/// `Buffer.from(payload, 'base64')`; `None` where it throws.
fn buffer_from(payload: Option<&Js>) -> Option<Vec<u8>> {
    let bytes = |items: &[Js]| items.iter().map(|v| to_uint8(Some(v))).collect();
    match payload? {
        Js::Str(s) => Some(base64_decode(s)),
        Js::Arr(items) => Some(bytes(items)),
        // An own `valueOf` that is set is called first, and a JSON value is no function.
        obj @ Js::Obj(_) if truthy(get(obj, "valueOf").ok()?) => None,
        obj @ Js::Obj(fields) => match get(obj, "length").ok()? {
            Some(Js::Num(len)) => {
                // `obj[i]` for each index below the length; a missing one is `undefined`, 0. A
                // length no buffer can hold throws, which the caller's `try` swallows.
                let n = if *len > 0.0 { len.trunc() as usize } else { 0 };
                let mut bytes = Vec::new();
                bytes.try_reserve_exact(n).ok()?;
                bytes.resize(n, 0);
                for (k, v) in fields {
                    let text = String::from_utf16_lossy(k);
                    let index = text.parse::<usize>().ok().filter(|i| i.to_string() == text);
                    if let Some(slot) = index.and_then(|i| bytes.get_mut(i)) {
                        *slot = to_uint8(Some(v));
                    }
                }
                Some(bytes)
            }
            Some(_) => Some(Vec::new()),
            None => match (get(obj, "type").ok()?, get(obj, "data").ok()?) {
                (Some(Js::Str(t)), Some(Js::Arr(data))) if *t == units("Buffer") => {
                    Some(bytes(data))
                }
                _ => None,
            },
        },
        _ => None,
    }
}

// ---------- secure-config.ts ----------

/// One of the two files under `settings/`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum File {
    /// `secure-config.json` (`paths.secureConfigFile`).
    Secure,
    /// `local-secrets.json`, the F-D5 plaintext fallback.
    Fallback,
}

/// A Node fs error: `message` is Node's, path included.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct FsError {
    pub(crate) code: String,
    pub(crate) syscall: String,
    pub(crate) message: String,
}

/// What a call throws.
#[derive(Debug, PartialEq)]
pub(crate) enum Thrown {
    Fs(FsError),
    Syntax(U16),
    Type(String),
    Range(String),
    Error(String),
}

pub(crate) trait Effects {
    /// `existsSync`.
    fn exists(&self, file: File) -> bool;
    /// `readFileSync(file)`.
    fn read(&self, file: File) -> Result<Vec<u8>, FsError>;
    /// `writeFileSync(file, text, 'utf8')`.
    fn write(&self, file: File, text: &str) -> Result<(), FsError>;
    /// `safeStorage.isEncryptionAvailable()`.
    fn keystore(&self) -> bool;
    /// `safeStorage.encryptString(text)`.
    fn encrypt(&self, text: &str) -> Result<Vec<u8>, String>;
    /// `safeStorage.decryptString(bytes)`.
    fn decrypt(&self, bytes: &[u8]) -> Result<String, String>;
    /// `randomBytes(32).toString('hex')`.
    fn random_hex(&self) -> String;
    /// `console.error(line)`.
    fn warn(&self, line: &str);
}

const UNAVAILABLE: &str = concat!(
    "[secure-config] WARNING: the OS keystore (safeStorage/DPAPI) is unavailable. ",
    "CSRF/TOTP secrets are being stored in a plaintext fallback file inside your profile folder, ",
    "and no AI API key will be stored. This is less secure than the normal encrypted storage."
);
const LEGACY_KEY: &str = concat!(
    "[secure-config] WARNING: found a plaintext fallback AI API key from an older version and discarded it. ",
    "Please re-enter your AI API key in Settings."
);
const REFUSE: &str = concat!(
    "Refusing to store the AI API key: the OS keystore is unavailable, so it cannot be encrypted. ",
    "Fix the keystore (or run on a system with DPAPI available) and try again."
);

fn text_of(bytes: &[u8]) -> U16 {
    units(&String::from_utf8_lossy(bytes))
}

fn ai_empty() -> (U16, Js) {
    (units("aiApiKey"), Js::Str(Vec::new()))
}

/// The own enumerable properties a spread copies (strings give their code units).
fn entries(value: &Js) -> Vec<(U16, Js)> {
    let index = |i: usize| units(&i.to_string());
    match value {
        Js::Str(s) => s
            .iter()
            .enumerate()
            .map(|(i, &c)| (index(i), Js::Str(vec![c])))
            .collect(),
        Js::Arr(items) => items
            .iter()
            .enumerate()
            .map(|(i, v)| (index(i), v.clone()))
            .collect(),
        Js::Obj(fields) => fields.clone(),
        _ => Vec::new(),
    }
}

/// `saveSecureSecrets(paths, secrets)`.
pub(crate) fn save_secure_secrets(e: &impl Effects, secrets: &Js) -> Result<(), Thrown> {
    let payload = json_stringify(secrets, 0)?;
    if e.keystore() {
        let encrypted = STANDARD.encode(e.encrypt(&payload).map_err(Thrown::Error)?);
        let file = Js::Obj(vec![
            (units("version"), Js::Num(1.0)),
            (units("encryption"), Js::Str(units("safeStorage"))),
            (units("payload"), Js::Str(units(&encrypted))),
        ]);
        return e
            .write(File::Secure, &format!("{}\n", json_stringify(&file, 2)?))
            .map_err(Thrown::Fs);
    }
    if truthy(get(secrets, "aiApiKey")?) {
        return Err(Thrown::Error(REFUSE.into()));
    }
    e.warn(UNAVAILABLE);
    // `{ ...secrets, aiApiKey: '' }`
    let stripped = object(entries(secrets).into_iter().chain([ai_empty()]).collect());
    e.write(
        File::Fallback,
        &format!("{}\n", json_stringify(&stripped, 2)?),
    )
    .map_err(Thrown::Fs)
}

/// The `try` block of `loadOrCreateSecureSecrets`: `None` where it throws or does not return.
fn load_encrypted(e: &impl Effects) -> Option<Js> {
    let file = json_parse(&text_of(&e.read(File::Secure).ok()?)).ok()?;
    if get(&file, "encryption").ok()? != Some(&Js::Str(units("safeStorage"))) || !e.keystore() {
        return None;
    }
    let decrypted = e.decrypt(&buffer_from(get(&file, "payload").ok()?)?).ok()?;
    let value = json_parse(&units(&decrypted)).ok()?;
    // `{ aiApiKey: '', ...JSON.parse(decrypted) }`
    Some(object(
        [ai_empty()].into_iter().chain(entries(&value)).collect(),
    ))
}

/// `loadOrCreateSecureSecrets(paths)`.
pub(crate) fn load_or_create_secure_secrets(e: &impl Effects) -> Result<Js, Thrown> {
    if e.exists(File::Secure)
        && let Some(secrets) = load_encrypted(e)
    {
        return Ok(secrets);
    }
    let fresh = || Js::Str(units(&e.random_hex()));
    let (csrf, totp) = if e.exists(File::Fallback) {
        let text = text_of(&e.read(File::Fallback).map_err(Thrown::Fs)?);
        let parsed = json_parse(&text).map_err(Thrown::Syntax)?;
        if truthy(get(&parsed, "aiApiKey")?) {
            e.warn(LEGACY_KEY);
        }
        // `parsed[key] ?? randomBytes(32).toString('hex')`
        let kept = |key: &str| {
            get(&parsed, key)
                .ok()
                .flatten()
                .filter(|v| **v != Js::Null)
                .cloned()
                .unwrap_or_else(fresh)
        };
        let csrf = kept("csrfSecret");
        (csrf, kept("totpEncryptionKey"))
    } else {
        let csrf = fresh();
        (csrf, fresh())
    };
    let secrets = Js::Obj(vec![
        (units("csrfSecret"), csrf),
        (units("totpEncryptionKey"), totp),
        ai_empty(),
    ]);
    save_secure_secrets(e, &secrets)?;
    Ok(secrets)
}

/// `maskApiKey(key)`.
pub(crate) fn mask(key: &[u16]) -> U16 {
    let dots = units("••••••••");
    match key.len() {
        0 => Vec::new(),
        n if n > 4 => [&dots[..], &key[n - 4..]].concat(),
        _ => dots,
    }
}

// ---------- the bridge: the shim's fakes and scenarios ----------

const PREFIX: &[u8] = b"fake-safeStorage:";
const INVALID: &str = "TypeError: invalid scenario";

/// The shim's temporary `settings/` folder (a file's bytes, or `None` for a folder), fake
/// keystore, counting `randomBytes` and `console.error` lines.
struct Mem {
    settings: bool,
    keystore: bool,
    files: RefCell<HashMap<File, Option<Vec<u8>>>>,
    random: Cell<u8>,
    logs: RefCell<Vec<String>>,
}

fn fs_error(code: &str, text: &str, syscall: &str, file: Option<File>) -> FsError {
    let path = file.map_or(String::new(), |f| {
        format!(
            " '<settingsDir>\\{}'",
            if f == File::Secure {
                "secure-config.json"
            } else {
                "local-secrets.json"
            }
        )
    });
    FsError {
        code: code.into(),
        syscall: syscall.into(),
        message: format!("{code}: {text}, {syscall}{path}"),
    }
}

impl Effects for Mem {
    fn exists(&self, file: File) -> bool {
        self.files.borrow().contains_key(&file)
    }
    fn read(&self, file: File) -> Result<Vec<u8>, FsError> {
        match self.files.borrow().get(&file) {
            Some(Some(bytes)) => Ok(bytes.clone()),
            Some(None) => Err(fs_error(
                "EISDIR",
                "illegal operation on a directory",
                "read",
                None,
            )),
            None => Err(fs_error(
                "ENOENT",
                "no such file or directory",
                "open",
                Some(file),
            )),
        }
    }
    fn write(&self, file: File, text: &str) -> Result<(), FsError> {
        match self.files.borrow_mut().entry(file) {
            _ if !self.settings => Err(fs_error(
                "ENOENT",
                "no such file or directory",
                "open",
                Some(file),
            )),
            std::collections::hash_map::Entry::Occupied(o) if o.get().is_none() => Err(fs_error(
                "EISDIR",
                "illegal operation on a directory",
                "open",
                Some(file),
            )),
            slot => {
                slot.insert_entry(Some(text.as_bytes().to_vec()));
                Ok(())
            }
        }
    }
    fn keystore(&self) -> bool {
        self.keystore
    }
    fn encrypt(&self, text: &str) -> Result<Vec<u8>, String> {
        Ok([PREFIX, text.as_bytes()].concat())
    }
    fn decrypt(&self, bytes: &[u8]) -> Result<String, String> {
        let rest = bytes.strip_prefix(PREFIX).ok_or(
            "Error while decrypting the ciphertext provided to safeStorage.decryptString.",
        )?;
        Ok(String::from_utf8_lossy(rest).into_owned())
    }
    fn random_hex(&self) -> String {
        self.random.set(self.random.get().wrapping_add(1));
        format!("{:02x}", self.random.get()).repeat(32)
    }
    fn warn(&self, line: &str) {
        self.logs.borrow_mut().push(line.into());
    }
}

/// A scenario file: `{ text }`, `{ base64 }` or `{ directory: true }`.
fn entry(value: Option<&Js>) -> Result<Option<Option<Vec<u8>>>, String> {
    let Some(Js::Obj(fields)) = value else {
        return value.map_or(Ok(None), |_| Err(INVALID.into()));
    };
    match fields.as_slice() {
        [(k, Js::Str(t))] if *k == units("text") => {
            Ok(Some(Some(String::from_utf16_lossy(t).into_bytes())))
        }
        [(k, Js::Str(t))] if *k == units("base64") => Ok(Some(Some(base64_decode(t)))),
        [(k, Js::Bool(true))] if *k == units("directory") => Ok(Some(None)),
        _ => Err(INVALID.into()),
    }
}

/// The shim's `parse`: the effects and, for `save`, the secrets.
fn scenario(input: &str) -> Result<(Mem, Option<Js>), String> {
    let s = json_parse(&units(input)).map_err(|_| INVALID.to_string())?;
    let Js::Obj(fields) = &s else {
        return Err(INVALID.into());
    };
    let field = |k: &str| get(&s, k).ok().flatten();
    let is = |k: &str, t: &str| field(k) == Some(&Js::Str(units(t)));
    let allowed = [
        "keystore", "settings", "secure", "fallback", "call", "secrets",
    ]
    .map(units);
    let ok = fields.iter().all(|(k, _)| allowed.contains(k))
        && (is("keystore", "available") || is("keystore", "unavailable"))
        && (field("settings").is_none() || is("settings", "present") || is("settings", "missing"));
    let (secure, fallback) = (entry(field("secure"))?, entry(field("fallback"))?);
    if !ok || (is("settings", "missing") && (secure.is_some() || fallback.is_some())) {
        return Err(INVALID.into());
    }
    let names = ["csrfSecret", "totpEncryptionKey", "aiApiKey"];
    let secrets = match field("secrets") {
        None if is("call", "load") => None,
        Some(x @ Js::Obj(f)) if is("call", "save") && f.len() == 3 => {
            let strings = names
                .iter()
                .all(|k| matches!(get(x, k), Ok(Some(Js::Str(_)))));
            Some(strings.then(|| x.clone()).ok_or(INVALID)?)
        }
        _ => return Err(INVALID.into()),
    };
    let files = [(File::Secure, secure), (File::Fallback, fallback)]
        .into_iter()
        .filter_map(|(f, e)| Some((f, e?)));
    let mem = Mem {
        settings: !is("settings", "missing"),
        keystore: is("keystore", "available"),
        files: RefCell::new(files.collect()),
        random: Cell::new(0),
        logs: RefCell::new(Vec::new()),
    };
    Ok((mem, secrets))
}

/// A `Js` as the bridge returns it (lone surrogates and special numbers as markers).
fn to_value(value: &Js) -> Value {
    match value {
        Js::Null => Value::Null,
        Js::Bool(b) => Value::Bool(*b),
        Js::Num(n) => js::number(*n),
        Js::Str(s) => js::utf16_string(s),
        Js::Arr(items) => Value::Array(items.iter().map(to_value).collect()),
        Js::Obj(fields) => Value::Object(
            fields
                .iter()
                .map(|(k, v)| (String::from_utf16_lossy(k), to_value(v)))
                .collect(),
        ),
    }
}

/// Port of `secureConfigOnce`.
pub fn secure_config_once(input: String) -> Result<serde_json::Value, String> {
    let (mem, secrets) = scenario(&input)?;
    let outcome = match &secrets {
        None => load_or_create_secure_secrets(&mem).map(|v| to_value(&v)),
        Some(s) => save_secure_secrets(&mem, s).map(|()| Value::Null),
    };
    let mut out = Map::new();
    let _ = match outcome {
        Ok(v) => out.insert("result".into(), v),
        Err(Thrown::Fs(f)) => out.insert(
            "error".into(),
            json!({"name": "Error", "message": f.message, "code": f.code, "syscall": f.syscall}),
        ),
        Err(Thrown::Syntax(m)) => out.insert(
            "error".into(),
            json!({"name": "SyntaxError", "message": js::utf16_string(&m)}),
        ),
        Err(Thrown::Type(m)) => {
            out.insert("error".into(), json!({"name": "TypeError", "message": m}))
        }
        Err(Thrown::Range(m)) => {
            out.insert("error".into(), json!({"name": "RangeError", "message": m}))
        }
        Err(Thrown::Error(m)) => out.insert("error".into(), json!({"name": "Error", "message": m})),
    };
    out.insert("logs".into(), json!(*mem.logs.borrow()));
    for (key, file) in [("secure", File::Secure), ("fallback", File::Fallback)] {
        let state = match mem.files.borrow().get(&file) {
            None => json!({"none": true}),
            Some(None) => json!({"directory": true}),
            Some(Some(bytes)) => json!({"base64": STANDARD.encode(bytes)}),
        };
        out.insert(key.into(), state);
    }
    Ok(Value::Object(out))
}

/// Port of `maskApiKey`.
pub fn mask_api_key(key: serde_json::Value) -> Result<serde_json::Value, String> {
    let units = js::string_units(&key).ok_or("TypeError: key is not a string")?;
    Ok(js::utf16_string(&mask(&units)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_parse_errors_read_like_v8() {
        let err =
            |t: &str| String::from_utf16_lossy(&json_parse(&units(t)).err().unwrap_or_default());
        assert_eq!(
            err("{\r\n\"a\" 1}"),
            "Expected ':' after property name in JSON at position 7 (line 2 column 5)"
        );
        assert_eq!(
            err(&"x".repeat(21)),
            "Unexpected token 'x', \"xxxxxxxxxx\"... is not valid JSON"
        );
        assert_eq!(
            err("tr1"),
            "Unexpected number in JSON at position 2 (line 1 column 3)"
        );
        assert_eq!(err("NaN"), "\"NaN\" is not valid JSON");
        let deep = format!("{}{}", "[".repeat(100_000), "]".repeat(100_000));
        let parsed = json_parse(&units(&deep)).unwrap_or(Js::Null);
        assert_eq!(
            json_stringify(&parsed.clone(), 0).map(|t| t.len()),
            Ok(200_000)
        );
        let nested = |d: usize| json_parse(&units(&format!("{}{}", "[".repeat(d), "]".repeat(d))));
        // The outer array is depth 0: 3885 nested arrays reach depth 3884.
        let fails = |d: usize, indent| {
            json_stringify(&nested(d).unwrap_or(Js::Null), indent)
                == Err(Thrown::Range("Maximum call stack size exceeded".into()))
        };
        assert!(fails(3885, 2));
        assert!(!fails(3885, 0));
        assert!(!fails(3884, 2));
    }

    #[test]
    fn stringify_and_buffers_follow_js() {
        let v = json_parse(&units(r#"{"b":[1e21,-0,"\ud800\u0001"],"1":{}}"#)).unwrap_or(Js::Null);
        assert_eq!(
            json_stringify(&v, 0).unwrap_or_default(),
            r#"{"1":{},"b":[1e+21,0,"\ud800\u0001"]}"#
        );
        assert_eq!(base64_decode(&units("YW=Jj")), b"a");
        assert_eq!(string_to_number(&units(" 0x10 ")), 16.0);
        assert_eq!(to_uint8(Some(&Js::Str(units("0x200000000000011")))), 32);
        assert_eq!(
            to_js_string(&json_parse(&units(r#"[[1,[]],null,[true]]"#)).unwrap_or(Js::Null)),
            units("1,,,true")
        );
        let like = json_parse(&units(r#"{"length":4,"1":7,"01":9,"+2":9}"#)).unwrap_or(Js::Null);
        assert_eq!(buffer_from(Some(&like)), Some(vec![0, 7, 0, 0]));
        assert_eq!(mask(&units("abcde")), units("••••••••bcde"));
    }
}
