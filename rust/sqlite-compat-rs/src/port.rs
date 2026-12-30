//! The Rust port of `apps/api/src/common/sqlite-compat.ts`.
//!
//! `decodeJsonValue` stays in TypeScript (generic over `T`); the app glue handles it.
//! Strings are read and written as UTF-16 code units, so lone surrogates behave as in JS.

#![forbid(unsafe_code)]

use serde_json::{Map, Value, json};

use crate::js;

/// Port of `isSqliteDatabaseUrl` (`apps/api/src/common/sqlite-compat.ts:12`):
/// `typeof url === 'string' && url.startsWith('file:')`.
pub fn is_sqlite_database_url(url: Value) -> Result<bool, String> {
    let prefix: Vec<u16> = "file:".encode_utf16().collect();
    Ok(js::string_units(&url).is_some_and(|units| units.starts_with(&prefix)))
}

/// Port of `decodeNumberArray` (`apps/api/src/common/sqlite-compat.ts:17`): the numbers of a
/// native array, or of the top-level array in non-empty JSON text; `[]` otherwise.
pub fn decode_number_array(value: Value) -> Result<Vec<f64>, String> {
    if let Value::Array(items) = &value {
        return Ok(items.iter().filter_map(js::as_number).collect());
    }
    Ok(match js::string_units(&value) {
        Some(units) if !units.is_empty() => top_level_numbers(&units).unwrap_or_default(),
        _ => Vec::new(),
    })
}

/// Port of `encodeNumberArray` (`apps/api/src/common/sqlite-compat.ts:35`).
pub fn encode_number_array(values: Vec<f64>, sqlite: bool) -> Result<Value, String> {
    if !sqlite {
        return Ok(Value::Array(values.into_iter().map(js::number).collect()));
    }
    let items: Vec<String> = values.into_iter().map(number_json).collect();
    Ok(Value::String(format!("[{}]", items.join(","))))
}

/// Port of `encodeJsonValue` (`apps/api/src/common/sqlite-compat.ts:53`).
pub fn encode_json_value(value: Value, sqlite: bool) -> Result<Value, String> {
    if value.is_null() || js::is_undefined(&value) || !sqlite {
        return Ok(value);
    }
    let mut out = Vec::new();
    stringify(&value, &mut out)?;
    Ok(Value::String(String::from_utf16_lossy(&out)))
}

/// Port of `containsInsensitive` (`apps/api/src/common/sqlite-compat.ts:64`).
pub fn contains_insensitive(value: Value, sqlite: bool) -> Result<Value, String> {
    Ok(if sqlite {
        json!({ "contains": value })
    } else {
        json!({ "contains": value, "mode": "insensitive" })
    })
}

// ---- JSON.parse (validation + the numbers of a top-level array) ----

fn is_ws(c: u16) -> bool {
    matches!(c, 0x20 | 0x09 | 0x0a | 0x0d)
}

struct Scanner<'a> {
    s: &'a [u16],
    i: usize,
}

impl Scanner<'_> {
    fn peek(&self) -> Option<u16> {
        self.s.get(self.i).copied()
    }

    fn next(&mut self) -> Option<u16> {
        let c = self.peek()?;
        self.i += 1;
        Some(c)
    }

    fn ws(&mut self) {
        while self.peek().is_some_and(is_ws) {
            self.i += 1;
        }
    }

    fn expect(&mut self, c: u8) -> Option<()> {
        (self.next()? == u16::from(c)).then_some(())
    }

    fn literal(&mut self, word: &str) -> Option<()> {
        word.bytes().try_for_each(|b| self.expect(b))
    }

    /// A string literal, starting at its opening quote.
    fn string(&mut self) -> Option<()> {
        self.expect(b'"')?;
        loop {
            match self.next()? {
                0x22 => return Some(()),
                0x5c => match self.next()? {
                    0x22 | 0x5c | 0x2f | 0x62 | 0x66 | 0x6e | 0x72 | 0x74 => {}
                    0x75 => {
                        for _ in 0..4 {
                            if !char::from_u32(u32::from(self.next()?))?.is_ascii_hexdigit() {
                                return None;
                            }
                        }
                    }
                    _ => return None,
                },
                c if c < 0x20 => return None,
                _ => {}
            }
        }
    }

    fn digits(&mut self) -> usize {
        let start = self.i;
        while self.peek().is_some_and(|c| (0x30..=0x39).contains(&c)) {
            self.i += 1;
        }
        self.i - start
    }

    /// `-? (0 | [1-9][0-9]*) (. [0-9]+)? ([eE] [+-]? [0-9]+)?`, read as JS reads it.
    fn number(&mut self) -> Option<f64> {
        let start = self.i;
        if self.peek() == Some(u16::from(b'-')) {
            self.i += 1;
        }
        match self.peek()? {
            0x30 => self.i += 1,
            0x31..=0x39 => {
                self.digits();
            }
            _ => return None,
        }
        if self.peek() == Some(u16::from(b'.')) {
            self.i += 1;
            if self.digits() == 0 {
                return None;
            }
        }
        if matches!(self.peek(), Some(0x45 | 0x65)) {
            self.i += 1;
            if matches!(self.peek(), Some(0x2b | 0x2d)) {
                self.i += 1;
            }
            if self.digits() == 0 {
                return None;
            }
        }
        let text = String::from_utf16(&self.s[start..self.i]).ok()?;
        text.parse().ok()
    }

    /// `"key" ws :` inside an object.
    fn key(&mut self) -> Option<()> {
        self.ws();
        self.string()?;
        self.ws();
        self.expect(b':')
    }
}

/// `JSON.parse(text)`: `None` when it throws; else the numbers of a top-level array (empty for
/// any other top-level value). Iterative, so nesting depth is unbounded like V8's parser.
fn top_level_numbers(text: &[u16]) -> Option<Vec<f64>> {
    let mut p = Scanner { s: text, i: 0 };
    let mut stack: Vec<u8> = Vec::new();
    let mut numbers = Vec::new();
    'value: loop {
        p.ws();
        match p.peek()? {
            0x5b => {
                p.i += 1;
                p.ws();
                if p.peek() == Some(u16::from(b']')) {
                    p.i += 1;
                } else {
                    stack.push(b'[');
                    continue 'value;
                }
            }
            0x7b => {
                p.i += 1;
                p.ws();
                if p.peek() == Some(u16::from(b'}')) {
                    p.i += 1;
                } else {
                    stack.push(b'{');
                    p.key()?;
                    continue 'value;
                }
            }
            0x22 => p.string()?,
            0x74 => p.literal("true")?,
            0x66 => p.literal("false")?,
            0x6e => p.literal("null")?,
            0x2d | 0x30..=0x39 => {
                let n = p.number()?;
                if stack.as_slice() == b"[" {
                    numbers.push(n);
                }
            }
            _ => return None,
        }
        // After a value: separators and closers until the next value or the end.
        loop {
            p.ws();
            match stack.last() {
                None => {
                    if p.i != text.len() {
                        return None;
                    }
                    let top_is_array = text.iter().copied().find(|&c| !is_ws(c)) == Some(0x5b);
                    return Some(if top_is_array { numbers } else { Vec::new() });
                }
                Some(&b'[') => match p.next()? {
                    0x2c => continue 'value,
                    0x5d => {
                        stack.pop();
                    }
                    _ => return None,
                },
                Some(_) => match p.next()? {
                    0x2c => {
                        p.key()?;
                        continue 'value;
                    }
                    0x7d => {
                        stack.pop();
                    }
                    _ => return None,
                },
            }
        }
    }
}

// ---- JSON.stringify ----

/// A number as `JSON.stringify` writes it: `null` when not finite.
fn number_json(n: f64) -> String {
    if n.is_finite() {
        js::number_to_string(n)
    } else {
        "null".to_owned()
    }
}

fn push_str(out: &mut Vec<u16>, s: &str) {
    out.extend(s.encode_utf16());
}

/// `QuoteJSONString`: control characters and lone surrogates escaped, lowercase hex.
fn quote(units: &[u16], out: &mut Vec<u16>) {
    out.push(0x22);
    let mut i = 0;
    while i < units.len() {
        let c = units[i];
        match c {
            0x22 => push_str(out, "\\\""),
            0x5c => push_str(out, "\\\\"),
            0x08 => push_str(out, "\\b"),
            0x0c => push_str(out, "\\f"),
            0x0a => push_str(out, "\\n"),
            0x0d => push_str(out, "\\r"),
            0x09 => push_str(out, "\\t"),
            0xd800..=0xdbff
                if units
                    .get(i + 1)
                    .is_some_and(|n| (0xdc00..=0xdfff).contains(n)) =>
            {
                out.extend_from_slice(&units[i..i + 2]);
                i += 1;
            }
            c if c < 0x20 || (0xd800..=0xdfff).contains(&c) => {
                push_str(out, &format!("\\u{c:04x}"));
            }
            c => out.push(c),
        }
        i += 1;
    }
    out.push(0x22);
}

fn quote_str(s: &str, out: &mut Vec<u16>) {
    quote(&s.encode_utf16().collect::<Vec<u16>>(), out);
}

/// An object's own enumerable properties, `undefined` ones skipped.
fn stringify_object<'a>(
    entries: impl Iterator<Item = (String, &'a Value)>,
    out: &mut Vec<u16>,
) -> Result<(), String> {
    out.push(u16::from(b'{'));
    let mut first = true;
    for (key, value) in entries {
        if js::is_undefined(value) {
            continue;
        }
        if !first {
            out.push(u16::from(b','));
        }
        first = false;
        quote_str(&key, out);
        out.push(u16::from(b':'));
        stringify(value, out)?;
    }
    out.push(u16::from(b'}'));
    Ok(())
}

fn byte_entries(bytes: &[Value]) -> impl Iterator<Item = (String, &Value)> {
    bytes.iter().enumerate().map(|(i, b)| (i.to_string(), b))
}

/// `SerializeJSONProperty` for a value that is not `undefined`.
fn stringify(value: &Value, out: &mut Vec<u16>) -> Result<(), String> {
    match value {
        Value::Null => push_str(out, "null"),
        Value::Bool(b) => push_str(out, if *b { "true" } else { "false" }),
        Value::Number(_) => push_str(out, &number_json(js::as_number(value).unwrap_or(f64::NAN))),
        Value::String(s) => quote_str(s, out),
        Value::Array(items) => {
            out.push(u16::from(b'['));
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(u16::from(b','));
                }
                if js::is_undefined(item) {
                    push_str(out, "null");
                } else {
                    stringify(item, out)?;
                }
            }
            out.push(u16::from(b']'));
        }
        Value::Object(o) => stringify_marked(o, value, out)?,
    }
    Ok(())
}

fn stringify_marked(
    o: &Map<String, Value>,
    value: &Value,
    out: &mut Vec<u16>,
) -> Result<(), String> {
    let marker = (o.len() == 1)
        .then(|| o.iter().next())
        .flatten()
        .map(|(k, v)| (k.as_str(), v));
    match marker {
        Some(("$num", _)) => push_str(out, &number_json(js::as_number(value).unwrap_or(f64::NAN))),
        Some(("$utf16", _)) => quote(&js::string_units(value).unwrap_or_default(), out),
        Some(("$bigint", _)) => {
            return Err("TypeError: Do not know how to serialize a BigInt".into());
        }
        // Date.prototype.toJSON: the ISO string, or null for an invalid date.
        Some(("$date", Value::String(iso))) if iso != "Invalid" => quote_str(iso, out),
        Some(("$date", _)) => push_str(out, "null"),
        // RegExp, Map and Set have no own enumerable properties.
        Some(("$regexp" | "$map" | "$set", _)) => push_str(out, "{}"),
        // Uint8Array: index keys; Buffer: its toJSON.
        Some(("$bytes", Value::Array(bytes))) => stringify_object(byte_entries(bytes), out)?,
        Some(("$buffer", Value::Array(bytes))) => {
            push_str(out, "{\"type\":\"Buffer\",\"data\":");
            stringify(&Value::Array(bytes.clone()), out)?;
            out.push(u16::from(b'}'));
        }
        // A plain object whose one key looks like a marker.
        Some(("$object", Value::Object(inner))) => {
            stringify_object(inner.iter().map(|(k, v)| (k.clone(), v)), out)?;
        }
        _ => stringify_object(o.iter().map(|(k, v)| (k.clone(), v)), out)?,
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(s: &str) -> Value {
        Value::String(s.to_owned())
    }

    #[test]
    fn decodes_like_json_parse() {
        assert_eq!(
            decode_number_array(text("[1, \"2\", 3.5]")),
            Ok(vec![1.0, 3.5])
        );
        assert_eq!(
            decode_number_array(text("[1e400]")),
            Ok(vec![f64::INFINITY])
        );
        assert_eq!(decode_number_array(text("[01]")), Ok(vec![]));
        assert_eq!(decode_number_array(text("{\"a\":[1]}")), Ok(vec![]));
        assert_eq!(decode_number_array(text("[[1],2]")), Ok(vec![2.0]));
    }

    #[test]
    fn stringifies_like_json_stringify() {
        let v = json!({ "a": [1, { "$undefined": true }, "x\u{1}"], "b": { "$undefined": true } });
        assert_eq!(
            encode_json_value(v, true),
            Ok(text("{\"a\":[1,null,\"x\\u0001\"]}"))
        );
        assert_eq!(
            encode_json_value(json!({ "$utf16": [0xd800, 0x61] }), true),
            Ok(text("\"\\ud800a\""))
        );
        assert!(encode_json_value(json!({ "$bigint": "1" }), true).is_err());
    }
}
