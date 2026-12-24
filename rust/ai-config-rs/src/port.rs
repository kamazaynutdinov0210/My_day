//! The Rust port of `apps/desktop/src/ai-config.ts`, through its bridge shim
//! `apps/desktop/src/ai-config.bridge.ts`.
//!
//! The logic (`load_ai_config`, `save_ai_config`, `ai_env`, `test_ai_provider` and the base-URL
//! policy) is generic over [`Effects`]: the file `settings/ai-config.json` and `fetch`. The bridge
//! runs it on [`Mem`], an in-memory copy of what the shim sets up; `rust/app` gives it the real file
//! system and HTTP client. Strings are UTF-16 code units, as in JS, so lone surrogates survive.

#![forbid(unsafe_code)]

use crate::js;
use base64::Engine as _;
use serde_json::{Map, Value};
use std::collections::{HashMap, VecDeque};
use std::fmt::Write as _;
use std::sync::Mutex;

pub(crate) const OPENAI_BASE_URL: &str = "https://api.openai.com/v1";
pub(crate) const DEFAULT_MODEL: &str = "gpt-4o-mini";
pub(crate) const DEFAULT_TEMPERATURE: f64 = 0.3;
pub(crate) const DEFAULT_MAX_TOKENS: f64 = 1024.0;
const COMPATIBLE: &str = "openai-compatible";
const INVALID: &str = "TypeError: invalid scenario";
const UNREACHABLE: &str =
    "Could not reach the AI provider. Check the endpoint and your connection.";
const FILE_TOKEN: &str = "<aiConfigFile>";

pub(crate) fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

fn concat(parts: &[&[u16]]) -> Vec<u16> {
    parts.concat()
}

/// JS `String.prototype.trim` white space (WhiteSpace + LineTerminator).
fn is_js_space(unit: u16) -> bool {
    matches!(
        unit,
        0x09..=0x0D | 0x20 | 0xA0 | 0x1680 | 0x2000..=0x200A | 0x2028 | 0x2029 | 0x202F | 0x205F
            | 0x3000 | 0xFEFF
    )
}

/// `text` without the leading and trailing units that are `space`.
fn trim_by(text: &[u16], space: impl Fn(u16) -> bool) -> &[u16] {
    let start = text.iter().position(|&u| !space(u)).unwrap_or(text.len());
    let end = text
        .iter()
        .rposition(|&u| !space(u))
        .map_or(start, |i| i + 1);
    &text[start..end]
}

pub(crate) fn js_trim(text: &[u16]) -> &[u16] {
    trim_by(text, is_js_space)
}

/// `Math.min(hi, Math.max(lo, x))`: NaN stays NaN, and `-0` against `lo = 0` gives `+0`.
fn js_clamp(lo: f64, hi: f64, x: f64) -> f64 {
    if x.is_nan() {
        x
    } else if x <= lo {
        lo
    } else {
        x.min(hi)
    }
}

// ---------- the AI-endpoint policy ----------

/// `isLoopbackHost(url.hostname)`: `localhost`, `[::1]` or `/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/`.
/// The hostname is the parser's serialization, so these are exactly the domain `localhost`, the
/// IPv6 address `::1` and the IPv4 addresses in 127.0.0.0/8.
fn is_loopback_host(host: Option<url::Host<&str>>) -> bool {
    match host {
        Some(url::Host::Domain(name)) => name.to_lowercase() == "localhost",
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip == std::net::Ipv6Addr::LOCALHOST,
        None => false,
    }
}

/// `new URL(value)` (WHATWG): the URL parser reads the string as a USVString, so a lone
/// surrogate becomes U+FFFD first.
///
/// Node parses with ada, which checks Punycode only in a host that is not all ASCII once
/// percent-decoded: `https://xn--a.com` parses there, where the `url` crate's IDNA step refuses
/// it. So when IDNA refuses, parse again with every `xn--` (any case, percent-encoded or not) made
/// `xq--`, and every non-ASCII character and `%80`..`%FF` made `^`: a forbidden host code point,
/// so the retry parses only if the host was all ASCII, and outside the host it changes nothing
/// that is read. Only scheme, host and credentials are read from the result, and `xq--` changes
/// none of them that matter (no such host is loopback).
fn parse_url(value: &[u16]) -> Option<url::Url> {
    // The parser drops every ASCII tab and newline before reading the host.
    let text = String::from_utf16_lossy(value).replace(['\t', '\n', '\r'], "");
    match url::Url::parse(&text) {
        Err(url::ParseError::IdnaError) => url::Url::parse(&unreserve_ace(&text)).ok(),
        parsed => parsed.ok(),
    }
}

/// `text` with each `xn--` (ASCII case-insensitive, each byte literal or `%XX`) replaced by `xq--`,
/// and each non-ASCII character or `%XX` of a byte past 0x7F by `^`.
fn unreserve_ace(text: &str) -> String {
    let bytes = text.as_bytes();
    let byte_at = |j: usize| -> Option<(u8, usize)> {
        let hex = bytes
            .get(j + 1..j + 3)
            .and_then(|h| std::str::from_utf8(h).ok());
        match (
            bytes.get(j)?,
            hex.and_then(|h| u8::from_str_radix(h, 16).ok()),
        ) {
            (b'%', Some(decoded)) => Some((decoded, 3)),
            (&b, _) => Some((b, 1)),
        }
    };
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while let Some(c) = text[i..].chars().next() {
        let mut j = i;
        let ace = b"xn--".iter().all(|want| match byte_at(j) {
            Some((b, len)) if b.to_ascii_lowercase() == *want => {
                j += len;
                true
            }
            _ => false,
        });
        if ace {
            out.push_str("xq--");
            i = j;
        } else if let Some((0x80.., 3)) = byte_at(i) {
            out.push('^');
            i += 3;
        } else if !c.is_ascii() {
            out.push('^');
            i += c.len_utf8();
        } else {
            out.push(c);
            i += c.len_utf8();
        }
    }
    out
}

/// `isAllowedAiBaseUrl`: HTTPS to any host, or HTTP only to loopback.
pub(crate) fn allowed_base_url(value: &[u16]) -> bool {
    if value.is_empty() {
        return false;
    }
    let Some(url) = parse_url(value) else {
        return false;
    };
    match url.scheme() {
        "https" => true,
        "http" => is_loopback_host(url.host()),
        _ => false,
    }
}

/// `sanitizeAiBaseUrl` of a string: the trimmed value if allowed, else empty.
pub(crate) fn sanitize_units(value: &[u16]) -> Vec<u16> {
    let trimmed = js_trim(value);
    if !trimmed.is_empty() && allowed_base_url(trimmed) {
        trimmed.to_vec()
    } else {
        Vec::new()
    }
}

// ---------- the config ----------

/// An `AiConfig` value. `provider` is kept as given: every use only asks whether it is `'openai'`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct AiConfig {
    pub(crate) provider: Vec<u16>,
    pub(crate) model: Vec<u16>,
    pub(crate) base_url: Vec<u16>,
    pub(crate) temperature: f64,
    pub(crate) max_tokens: f64,
}

impl AiConfig {
    pub(crate) fn default_config() -> Self {
        AiConfig {
            provider: units(COMPATIBLE),
            model: units(DEFAULT_MODEL),
            base_url: Vec::new(),
            temperature: DEFAULT_TEMPERATURE,
            max_tokens: DEFAULT_MAX_TOKENS,
        }
    }

    pub(crate) fn is_openai(&self) -> bool {
        self.provider == units("openai")
    }

    /// The object JS returns (keys in source order).
    pub(crate) fn to_value(&self) -> Value {
        js_value(&self.to_json())
    }

    fn to_json(&self) -> JsVal {
        JsVal::Obj(vec![
            (units("provider"), JsVal::Str(self.provider.clone())),
            (units("model"), JsVal::Str(self.model.clone())),
            (units("baseUrl"), JsVal::Str(self.base_url.clone())),
            (units("temperature"), JsVal::Num(self.temperature)),
            (units("maxTokens"), JsVal::Num(self.max_tokens)),
        ])
    }
}

/// `resolvedBaseUrl`: policy-checked provider URL, disallowed values fall back to OpenAI.
fn resolved_base_url(config: &AiConfig) -> Vec<u16> {
    if config.is_openai() {
        return units(OPENAI_BASE_URL);
    }
    let url = sanitize_units(&config.base_url);
    if url.is_empty() {
        units(OPENAI_BASE_URL)
    } else {
        url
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

impl FsError {
    fn to_value(&self) -> Value {
        let text = |s: &str| Value::from(s);
        result_object(vec![
            ("name", text("Error")),
            ("message", text(&self.message)),
            ("code", text(&self.code)),
            ("syscall", text(&self.syscall)),
        ])
    }
}

/// One `fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout_ms) })`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Request {
    pub(crate) url: Vec<u16>,
    pub(crate) method: &'static str,
    pub(crate) headers: Vec<(&'static str, Vec<u16>)>,
    pub(crate) body: Option<String>,
    pub(crate) timeout_ms: u64,
}

/// What `ai-config.ts` does to the outside world.
pub(crate) trait Effects {
    /// `existsSync(paths.aiConfigFile)`.
    fn exists(&self) -> bool;
    /// `readFileSync(paths.aiConfigFile)` (the bytes; the caller decodes UTF-8).
    fn read(&self) -> Result<Vec<u8>, FsError>;
    /// `writeFileSync(paths.aiConfigFile, text, 'utf8')`.
    fn write(&self, bytes: &[u8]) -> Result<(), FsError>;
    /// `fetch` of a request that `new Request` accepts: the response status, or `Err` when the
    /// promise rejects (network error, timeout).
    async fn fetch(&self, request: &Request) -> Result<u16, ()>;
}

/// `loadAiConfig(paths)`: defaults when the file is missing or unreadable, else each field
/// checked on its own.
pub(crate) fn load_ai_config(fx: &impl Effects) -> AiConfig {
    // A read or parse error is caught (defaults), and so is `raw.provider` of `null`.
    let read = || {
        fx.read()
            .ok()
            .filter(|b| b.len() <= MAX_JS_STRING)
            .and_then(|b| json_parse(&units(&String::from_utf8_lossy(&b))))
    };
    let raw = match if fx.exists() { read() } else { None } {
        None | Some(JsVal::Null) => return AiConfig::default_config(),
        Some(raw) => raw,
    };
    let field = |key: &str| raw.get(key);
    let mut config = AiConfig::default_config();
    if matches!(field("provider"), Some(JsVal::Str(s)) if *s == units("openai")) {
        config.provider = units("openai");
    }
    if let Some(JsVal::Str(model)) = field("model") {
        let trimmed = js_trim(model);
        if !trimmed.is_empty() {
            config.model = trimmed.to_vec();
        }
    }
    if let Some(JsVal::Str(url)) = field("baseUrl") {
        config.base_url = sanitize_units(url);
    }
    if let Some(JsVal::Num(t)) = field("temperature")
        && t.is_finite()
    {
        config.temperature = js_clamp(0.0, 2.0, *t);
    }
    if let Some(JsVal::Num(m)) = field("maxTokens")
        && m.is_finite()
    {
        config.max_tokens = js_clamp(1.0, 32000.0, m.floor());
    }
    config
}

/// `saveAiConfig(paths, config)`: normalizes, writes pretty JSON plus a newline, returns it.
pub(crate) fn save_ai_config(fx: &impl Effects, config: &AiConfig) -> Result<AiConfig, FsError> {
    let model = js_trim(&config.model);
    let floored = config.max_tokens.floor();
    let tokens = if floored.is_nan() || floored == 0.0 {
        DEFAULT_MAX_TOKENS
    } else {
        floored
    };
    let normalized = AiConfig {
        provider: units(if config.is_openai() {
            "openai"
        } else {
            COMPATIBLE
        }),
        model: if model.is_empty() {
            units(DEFAULT_MODEL)
        } else {
            model.to_vec()
        },
        base_url: sanitize_units(&config.base_url),
        temperature: js_clamp(0.0, 2.0, config.temperature),
        max_tokens: js_clamp(1.0, 32000.0, tokens),
    };
    // `JSON.stringify(normalized, null, 2)` of a flat object, plus the newline.
    let mut text = units("{");
    if let JsVal::Obj(fields) = normalized.to_json() {
        for (i, (key, item)) in fields.iter().enumerate() {
            text.extend(units(if i == 0 { "\n  " } else { ",\n  " }));
            quote(key, &mut text);
            text.extend(units(": "));
            stringify(item, &mut text);
        }
    }
    text.extend(units("\n}\n"));
    fx.write(String::from_utf16_lossy(&text).as_bytes())?;
    Ok(normalized)
}

/// What undici's `new Request(url, init)` refuses (a TypeError inside `fetch`): a URL that does not
/// parse or carries credentials, and a header value that is not a ByteString or, once leading and
/// trailing HTTP white space is stripped, holds NUL, CR or LF.
pub(crate) fn request_refused(request: &Request) -> bool {
    let url_bad = parse_url(&request.url)
        .is_none_or(|url| !url.username().is_empty() || url.password().is_some());
    url_bad
        || request.headers.iter().any(|(_, value)| {
            let stripped = trim_by(value, |u| matches!(u, 0x09 | 0x0A | 0x0D | 0x20));
            value.iter().any(|&u| u > 0xFF)
                || stripped.iter().any(|&u| matches!(u, 0 | 0x0A | 0x0D))
        })
}

async fn fetch(fx: &impl Effects, request: Request) -> Result<u16, ()> {
    if request_refused(&request) {
        return Err(());
    }
    fx.fetch(&request).await
}

/// `testAiProvider(config, apiKey)`: `(ok, message)`.
pub(crate) async fn test_ai_provider(
    fx: &impl Effects,
    config: &AiConfig,
    api_key: &[u16],
) -> (bool, Vec<u16>) {
    if api_key.is_empty() {
        return (false, units("No API key configured. Add one first."));
    }
    let mut base = resolved_base_url(config);
    while base.last() == Some(&u16::from(b'/')) {
        base.pop();
    }
    let auth = concat(&[&units("Bearer "), api_key]);
    let connected = || {
        (
            true,
            concat(&[&units("Connected to "), &config.model, &units(".")]),
        )
    };
    let unreachable = || (false, units(UNREACHABLE));
    let models = Request {
        url: concat(&[&base, &units("/models")]),
        method: "GET",
        headers: vec![("Authorization", auth.clone())],
        body: None,
        timeout_ms: 10_000,
    };
    match fetch(fx, models).await {
        Err(()) => return unreachable(),
        Ok(200..=299) => return connected(),
        Ok(status @ (401 | 403)) => {
            let text = format!("Authentication failed (HTTP {status}). Check the API key.");
            return (false, units(&text));
        }
        Ok(_) => {}
    }
    let body = JsVal::Obj(vec![
        (units("model"), JsVal::Str(config.model.clone())),
        (
            units("messages"),
            JsVal::Arr(vec![JsVal::Obj(vec![
                (units("role"), JsVal::Str(units("user"))),
                (units("content"), JsVal::Str(units("ping"))),
            ])]),
        ),
        (units("temperature"), JsVal::Num(0.0)),
        (units("max_tokens"), JsVal::Num(1.0)),
    ]);
    let mut text = Vec::new();
    stringify(&body, &mut text);
    let chat = Request {
        url: concat(&[&base, &units("/chat/completions")]),
        method: "POST",
        headers: vec![
            ("Authorization", auth),
            ("Content-Type", units("application/json")),
        ],
        body: Some(String::from_utf16_lossy(&text)),
        timeout_ms: 15_000,
    };
    match fetch(fx, chat).await {
        Err(()) => unreachable(),
        Ok(200..=299) => connected(),
        Ok(status) => (false, units(&format!("Provider returned HTTP {status}."))),
    }
}

// ---------- aiEnv on a JS value ----------

/// `obj[key]` of a JS value: `null` / `undefined` throw, other primitives have no such property.
fn property(value: &Value, key: &str) -> Result<Value, String> {
    let what = if value.is_null() {
        "null"
    } else if js::is_undefined(value) {
        "undefined"
    } else {
        ""
    };
    if !what.is_empty() {
        return Err(format!(
            "TypeError: Cannot read properties of {what} (reading '{key}')"
        ));
    }
    // A one-key `$` object is a marker (a primitive, a Date...) unless it is the `$object` escape.
    let object = match value.as_object() {
        Some(o) if o.len() == 1 && o.keys().all(|k| k.starts_with('$')) => {
            o.get("$object").and_then(Value::as_object)
        }
        o => o,
    };
    Ok(object
        .and_then(|o| o.get(key))
        .cloned()
        .unwrap_or_else(js::undefined))
}

/// `String(value)` of a primitive (the declared types only reach numbers).
fn js_string(value: &Value) -> Result<Value, String> {
    if let Some(n) = js::as_number(value) {
        return Ok(Value::from(js::number_to_string(n)));
    }
    match value {
        _ if js::string_units(value).is_some() => Ok(value.clone()),
        Value::Null => Ok(Value::from("null")),
        Value::Bool(b) => Ok(Value::from(b.to_string())),
        _ if js::is_undefined(value) => Ok(Value::from("undefined")),
        _ => Err(format!("TypeError: String() of {value} is not ported")),
    }
}

/// `aiEnv(config, apiKey)` on a JS value.
pub(crate) fn ai_env_value(config: &Value, api_key: Value) -> Result<Value, String> {
    let provider = property(config, "provider")?;
    let base_url = if provider == "openai" {
        units(OPENAI_BASE_URL)
    } else {
        let raw = property(config, "baseUrl")?;
        let url = js::string_units(&raw)
            .map(|u| sanitize_units(&u))
            .unwrap_or_default();
        if url.is_empty() {
            units(OPENAI_BASE_URL)
        } else {
            url
        }
    };
    let mut out = Map::new();
    out.insert("OPENAI_API_KEY".into(), api_key);
    out.insert(
        "OPENAI_COMPATIBLE_BASE_URL".into(),
        js::utf16_string(&base_url),
    );
    out.insert("AI_MODEL".into(), property(config, "model")?);
    out.insert(
        "AI_TEMPERATURE".into(),
        js_string(&property(config, "temperature")?)?,
    );
    out.insert(
        "AI_MAX_TOKENS".into(),
        js_string(&property(config, "maxTokens")?)?,
    );
    Ok(Value::Object(out))
}

// ---------- JSON.parse / JSON.stringify on UTF-16 ----------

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

fn quote(text: &[u16], out: &mut Vec<u16>) {
    let mut s = String::from("\"");
    for item in char::decode_utf16(text.iter().copied()) {
        let _ = match item {
            Ok('"') => write!(s, "\\\""),
            Ok('\\') => write!(s, "\\\\"),
            Ok('\u{8}') => write!(s, "\\b"),
            Ok('\u{c}') => write!(s, "\\f"),
            Ok('\n') => write!(s, "\\n"),
            Ok('\r') => write!(s, "\\r"),
            Ok('\t') => write!(s, "\\t"),
            Ok(c) if c < ' ' => write!(s, "\\u{:04x}", u32::from(c)),
            Ok(c) => write!(s, "{c}"),
            Err(e) => write!(s, "\\u{:04x}", e.unpaired_surrogate()),
        };
    }
    s.push('"');
    out.extend(s.encode_utf16());
}

/// `JSON.stringify(value)` of the values this module builds.
fn stringify(value: &JsVal, out: &mut Vec<u16>) {
    let comma = |out: &mut Vec<u16>, i: usize| {
        if i > 0 {
            out.push(u16::from(b','));
        }
    };
    match value {
        JsVal::Bool(b) => out.extend(units(&b.to_string())),
        JsVal::Num(n) if n.is_finite() => out.extend(units(&js::number_to_string(*n))),
        JsVal::Null | JsVal::Deep | JsVal::Num(_) => out.extend(units("null")),
        JsVal::Str(s) => quote(s, out),
        JsVal::Arr(items) => {
            out.push(u16::from(b'['));
            for (i, item) in items.iter().enumerate() {
                comma(out, i);
                stringify(item, out);
            }
            out.push(u16::from(b']'));
        }
        JsVal::Obj(fields) => {
            out.push(u16::from(b'{'));
            for (i, (key, item)) in fields.iter().enumerate() {
                comma(out, i);
                quote(key, out);
                out.push(u16::from(b':'));
                stringify(item, out);
            }
            out.push(u16::from(b'}'));
        }
    }
}

/// The JS value of a parsed or built `JsVal`, with the bridge's markers.
fn js_value(value: &JsVal) -> Value {
    match value {
        JsVal::Null | JsVal::Deep => Value::Null,
        JsVal::Bool(b) => Value::Bool(*b),
        JsVal::Num(n) => js::number(*n),
        JsVal::Str(s) => js::utf16_string(s),
        JsVal::Arr(items) => Value::Array(items.iter().map(js_value).collect()),
        JsVal::Obj(fields) => Value::Object(
            fields
                .iter()
                .map(|(k, v)| (String::from_utf16_lossy(k), js_value(v)))
                .collect(),
        ),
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

fn str_of(value: Option<&JsVal>) -> Result<Vec<u16>, String> {
    match value {
        Some(JsVal::Str(s)) => Ok(s.clone()),
        _ => Err(INVALID.into()),
    }
}

/// A scenario number: a JSON number or `"NaN"`, `"Infinity"`, `"-Infinity"`, `"-0"`.
fn num_of(value: Option<&JsVal>) -> Result<f64, String> {
    let special = |s: &Vec<u16>| {
        ["NaN", "Infinity", "-Infinity", "-0"]
            .iter()
            .any(|w| units(w) == *s)
    };
    match value {
        Some(JsVal::Num(n)) => Ok(*n),
        Some(JsVal::Str(s)) if special(s) => String::from_utf16_lossy(s)
            .parse()
            .map_err(|_| INVALID.into()),
        _ => Err(INVALID.into()),
    }
}

fn scenario(input: &str) -> Result<JsVal, String> {
    json_parse(&units(input)).ok_or_else(|| INVALID.to_string())
}

fn config_of(value: Option<&JsVal>) -> Result<AiConfig, String> {
    let value = value.ok_or_else(|| INVALID.to_string())?;
    obj(
        value,
        &["provider", "model", "baseUrl", "temperature", "maxTokens"],
        &[],
    )?;
    Ok(AiConfig {
        provider: str_of(value.get("provider"))?,
        model: str_of(value.get("model"))?,
        base_url: str_of(value.get("baseUrl"))?,
        temperature: num_of(value.get("temperature"))?,
        max_tokens: num_of(value.get("maxTokens"))?,
    })
}

#[derive(Clone, Debug, PartialEq)]
enum MemFile {
    Directory,
    Bytes(Vec<u8>),
}

fn file_of(value: Option<&JsVal>) -> Result<Option<MemFile>, String> {
    let Some(value) = value else { return Ok(None) };
    let fields = obj(value, &[], &["text", "base64", "directory"])?;
    let [(key, item)] = fields else {
        return Err(INVALID.into());
    };
    match String::from_utf16_lossy(key).as_str() {
        "directory" if *item == JsVal::Bool(true) => Ok(Some(MemFile::Directory)),
        "text" => Ok(Some(MemFile::Bytes(
            String::from_utf16_lossy(&str_of(Some(item))?).into_bytes(),
        ))),
        "base64" => {
            // The shim's `/^[A-Za-z0-9+/]*={0,2}$/` with a length divisible by 4 is canonical padding;
            // Buffer ignores the unused bits of the last character.
            let text = str_of(Some(item))?;
            let engine = base64::engine::GeneralPurpose::new(
                &base64::alphabet::STANDARD,
                base64::engine::GeneralPurposeConfig::new().with_decode_allow_trailing_bits(true),
            );
            let bytes = engine
                .decode(String::from_utf16_lossy(&text))
                .map_err(|_| INVALID.to_string())?;
            Ok(Some(MemFile::Bytes(bytes)))
        }
        _ => Err(INVALID.into()),
    }
}

/// The shim's temp folder: `settings/` (present or not) and `settings/ai-config.json`.
pub(crate) struct Mem {
    parent: bool,
    readonly: bool,
    file: Mutex<Option<MemFile>>,
    replies: Mutex<VecDeque<Option<u16>>>,
    requests: Mutex<Vec<Value>>,
}

impl Mem {
    fn new(file: Option<MemFile>) -> Self {
        Mem {
            parent: true,
            readonly: false,
            file: Mutex::new(file),
            replies: Mutex::new(VecDeque::new()),
            requests: Mutex::new(Vec::new()),
        }
    }

    fn file(&self) -> Option<MemFile> {
        self.file.lock().map(|f| f.clone()).unwrap_or(None)
    }

    fn error(code: &str, text: &str) -> FsError {
        FsError {
            code: code.into(),
            syscall: "open".into(),
            message: format!("{code}: {text}, open '{FILE_TOKEN}'"),
        }
    }

    fn file_after(&self) -> Value {
        result_object(vec![match self.file() {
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
        self.file().is_some()
    }

    fn read(&self) -> Result<Vec<u8>, FsError> {
        match self.file() {
            Some(MemFile::Bytes(b)) => Ok(b),
            Some(MemFile::Directory) => {
                Err(Mem::error("EISDIR", "illegal operation on a directory"))
            }
            None => Err(Mem::error("ENOENT", "no such file or directory")),
        }
    }

    fn write(&self, bytes: &[u8]) -> Result<(), FsError> {
        let file = self.file();
        if !self.parent {
            return Err(Mem::error("ENOENT", "no such file or directory"));
        }
        if file == Some(MemFile::Directory) {
            return Err(Mem::error("EISDIR", "illegal operation on a directory"));
        }
        if self.readonly {
            return Err(Mem::error("EPERM", "operation not permitted"));
        }
        if let Ok(mut slot) = self.file.lock() {
            *slot = Some(MemFile::Bytes(bytes.to_vec()));
        }
        Ok(())
    }

    async fn fetch(&self, request: &Request) -> Result<u16, ()> {
        let headers = request.headers.iter();
        let headers = headers.map(|(name, value)| ((*name).to_string(), js::utf16_string(value)));
        let entry = result_object(vec![
            ("url", js::utf16_string(&request.url)),
            ("method", Value::from(request.method)),
            ("headers", Value::Object(headers.collect())),
            (
                "body",
                request.body.clone().map_or(Value::Null, Value::from),
            ),
            ("timeoutMs", Value::from(request.timeout_ms)),
        ]);
        if let Ok(mut log) = self.requests.lock() {
            log.push(entry);
        }
        let reply = self
            .replies
            .lock()
            .ok()
            .and_then(|mut r| r.pop_front())
            .flatten();
        reply.ok_or(())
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

/// Port of `isAllowedAiBaseUrl` (declared `string`: other values are not ported).
pub fn is_allowed_ai_base_url(value: serde_json::Value) -> Result<bool, String> {
    let text =
        js::string_units(&value).ok_or_else(|| format!("TypeError: {value} is not a string"))?;
    Ok(allowed_base_url(&text))
}

/// Port of `sanitizeAiBaseUrl`.
pub fn sanitize_ai_base_url(value: serde_json::Value) -> Result<serde_json::Value, String> {
    let url = js::string_units(&value)
        .map(|u| sanitize_units(&u))
        .unwrap_or_default();
    Ok(js::utf16_string(&url))
}

/// Port of `aiEnv`.
pub fn ai_env(
    config: serde_json::Value,
    api_key: serde_json::Value,
) -> Result<serde_json::Value, String> {
    ai_env_value(&config, api_key)
}

/// Port of `defaultAiConfig`.
pub fn default_ai_config() -> Result<serde_json::Value, String> {
    Ok(AiConfig::default_config().to_value())
}

/// Port of `openAiBaseUrl`.
pub fn open_ai_base_url() -> Result<String, String> {
    Ok(OPENAI_BASE_URL.to_string())
}

/// Port of `aiEnvOnce`.
pub fn ai_env_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &["config", "apiKey"], &[])?;
    let config = config_of(s.get("config"))?;
    let api_key = str_of(s.get("apiKey"))?;
    ai_env_value(&config.to_value(), js::utf16_string(&api_key))
}

/// Port of `loadAiConfigOnce`.
pub fn load_ai_config_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &[], &["file"])?;
    let mem = Mem::new(file_of(s.get("file"))?);
    Ok(result_object(vec![(
        "result",
        load_ai_config(&mem).to_value(),
    )]))
}

/// Port of `saveAiConfigOnce`.
pub fn save_ai_config_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &["config"], &["file", "parent", "readonly"])?;
    let config = config_of(s.get("config"))?;
    let file = file_of(s.get("file"))?;
    let parent = match s.get("parent") {
        None => true,
        Some(v) => match String::from_utf16_lossy(&str_of(Some(v))?).as_str() {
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
    let mut mem = Mem::new(file);
    mem.parent = parent;
    mem.readonly = readonly;
    let outcome = match save_ai_config(&mem, &config) {
        Ok(saved) => ("result", saved.to_value()),
        Err(e) => ("error", e.to_value()),
    };
    Ok(result_object(vec![outcome, ("file", mem.file_after())]))
}

/// Port of `testAiProviderOnce`.
pub async fn test_ai_provider_once(input: String) -> Result<serde_json::Value, String> {
    let s = scenario(&input)?;
    obj(&s, &["config", "apiKey"], &["replies"])?;
    let config = config_of(s.get("config"))?;
    let api_key = str_of(s.get("apiKey"))?;
    let mut replies = VecDeque::new();
    match s.get("replies") {
        None => {}
        Some(JsVal::Arr(items)) => {
            for item in items {
                let [(key, value)] = obj(item, &[], &["status", "reject"])? else {
                    return Err(INVALID.into());
                };
                replies.push_back(match (String::from_utf16_lossy(key).as_str(), value) {
                    ("reject", JsVal::Bool(true)) => None,
                    ("status", JsVal::Num(n))
                        if n.fract() == 0.0 && (200.0..=599.0).contains(n) =>
                    {
                        Some(*n as u16)
                    }
                    _ => return Err(INVALID.into()),
                });
            }
        }
        Some(_) => return Err(INVALID.into()),
    }
    let mem = Mem::new(None);
    if let Ok(mut slot) = mem.replies.lock() {
        *slot = replies;
    }
    let (ok, message) = test_ai_provider(&mem, &config, &api_key).await;
    let result = result_object(vec![
        ("ok", Value::Bool(ok)),
        ("message", js::utf16_string(&message)),
    ]);
    let requests = mem.requests.lock().map(|r| r.clone()).unwrap_or_default();
    Ok(result_object(vec![
        ("result", result),
        ("requests", Value::Array(requests)),
    ]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(url: &str) -> bool {
        allowed_base_url(&units(url))
    }

    #[test]
    fn policy_matches_the_spec_cases() {
        assert!(allowed("https://attacker.example/v1"));
        assert!(allowed("http://[::1]:11434/v1"));
        assert!(allowed("http://127.1/"));
        assert!(!allowed("http://localhost./v1"));
        assert!(!allowed("http://192.168.1.10:1234/v1"));
        assert!(!allowed("ftp://127.0.0.1/v1"));
        assert!(!allowed(""));
    }

    #[test]
    fn json_round_trips_like_js() {
        let v = json_parse(&units(r#"{"a":1e400,"b":"\ud800","a":-0}"#));
        let Some(JsVal::Obj(fields)) = v else {
            panic!("not an object")
        };
        assert_eq!(fields.len(), 2);
        assert!(matches!(fields[0].1, JsVal::Num(n) if n == 0.0 && n.is_sign_negative()));
        assert_eq!(fields[1].1, JsVal::Str(vec![0xD800]));
        let deep = format!("{}{}", "[".repeat(200_000), "]".repeat(200_000));
        assert!(matches!(json_parse(&units(&deep)), Some(JsVal::Arr(_))));
        let many: String = (0..200_000).map(|i| format!("\"k{i}\":0,")).collect();
        let many = json_parse(&units(&format!("{{{many}\"k0\":1}}")));
        assert!(
            matches!(many, Some(JsVal::Obj(f)) if f.len() == 200_000 && f[0].1 == JsVal::Num(1.0))
        );
        assert_eq!(json_parse(&units("\u{FEFF}{}")), None);
        let mut out = Vec::new();
        let v = JsVal::Obj(vec![
            (units("a"), JsVal::Arr(vec![JsVal::Str(vec![0xDC00, 0x22])])),
            (units("b"), JsVal::Num(f64::NAN)),
        ]);
        stringify(&v, &mut out);
        assert_eq!(
            String::from_utf16_lossy(&out),
            "{\"a\":[\"\\udc00\\\"\"],\"b\":null}"
        );
        assert!(js_clamp(0.0, 2.0, -0.0).is_sign_positive());
        assert!(js_clamp(0.0, 2.0, f64::NAN).is_nan());
        assert_eq!(js_clamp(1.0, 32000.0, f64::INFINITY), 32000.0);
    }
}
