//! The Rust port of `apps/api/src/common/trust-proxy.ts` (security parity gate #4).
//!
//! `parseTrustProxy` validates `TRUST_PROXY`: `false`, `true`, a hop count 1-100, or one IP /
//! CIDR (prefix 1..=32 or 1..=128; `/0` is refused). `isIP` is Node v26's `node:net` check, which
//! is the two regexes of `lib/internal/net.js`.

#![forbid(unsafe_code)]

use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

/// Upper bound for a hop-count value (`MAX_TRUST_PROXY_HOPS`).
pub const MAX_TRUST_PROXY_HOPS: u32 = 100;

/// Node's `IPv4Reg` and `IPv6Reg`, zone id included (in JS `[0-9a-zA-Z-.:]` the `-` after a
/// range is a literal).
static IP: LazyLock<[Regex; 2]> = LazyLock::new(|| {
    let seg = "(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])";
    let (v4, s) = (format!(r"(?:{seg}\.){{3}}{seg}"), "(?:[0-9a-fA-F]{1,4})");
    let mut alts = vec![
        format!("(?:{s}:){{7}}(?:{s}|:)"),
        format!("(?:{s}:){{6}}(?:{v4}|:{s}|:)"),
        format!("(?:{s}:){{5}}(?::{v4}|(?::{s}){{1,2}}|:)"),
    ];
    for n in (1..=4).rev() {
        let (a, b) = (5 - n, 7 - n);
        let alt = format!("(?:{s}:){{{n}}}(?:(?::{s}){{0,{a}}}:{v4}|(?::{s}){{1,{b}}}|:)");
        alts.push(alt);
    }
    alts.push(format!("(?::(?:(?::{s}){{0,5}}:{v4}|(?::{s}){{1,7}}|:))"));
    let v6 = format!(r"^(?:{})(?:%[0-9a-zA-Z.:\-]{{1,}})?$", alts.join("|"));
    // INFALLIBLE: fixed patterns, compiled by every test.
    [format!("^{v4}$"), v6].map(|pattern| Regex::new(&pattern).unwrap())
});

/// `net.isIP(s)` as its largest CIDR prefix: 32 for IPv4, 128 for IPv6, `None` for 0. Node's
/// length and `:` pre-check before the IPv6 regex is only a fast path.
fn max_prefix(s: &str) -> Option<u32> {
    let [v4, v6] = &*IP;
    v4.is_match(s)
        .then_some(32)
        .or_else(|| v6.is_match(s).then_some(128))
}

/// `String.prototype.trim`'s set: WhiteSpace (incl. U+FEFF and every Zs) and LineTerminator.
/// Not `char::is_whitespace`: that adds U+0085 and drops U+FEFF.
fn is_js_space(c: char) -> bool {
    const SPACES: &str =
        "\t\n\u{B}\u{C}\r \u{A0}\u{1680}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}";
    SPACES.contains(c) || ('\u{2000}'..='\u{200A}').contains(&c)
}

/// `/^\d+$/.test(text)` (ASCII digits) then `Number(text)`, capped at `u32::MAX`.
fn digits(text: &str) -> Option<u32> {
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let significant = text.trim_start_matches('0');
    // INFALLIBLE: ASCII digits fail to parse only when empty (all zeros: 0) or past u32::MAX (cap).
    Some(
        significant
            .parse()
            .unwrap_or(if significant.is_empty() { 0 } else { u32::MAX }),
    )
}

fn parse(value: &str) -> Result<Value, String> {
    let raw = value.trim_matches(is_js_space);
    match raw.to_lowercase().as_str() {
        "" | "false" => return Ok(Value::Bool(false)),
        "true" => return Ok(Value::Bool(true)),
        _ => {}
    }
    if let Some(hops) = digits(raw) {
        return match hops {
            0 => Ok(Value::Bool(false)),
            1..=MAX_TRUST_PROXY_HOPS => Ok(Value::from(hops)),
            _ => Err(invalid(&value.encode_utf16().collect::<Vec<_>>())),
        };
    }
    let cidr = match raw.split('/').collect::<Vec<_>>()[..] {
        [address, prefix] => max_prefix(address).zip(digits(prefix)),
        _ => None,
    };
    // Reject /0: trusting every possible proxy defeats rate limiting.
    if max_prefix(raw).is_some() || cidr.is_some_and(|(max, prefix)| (1..=max).contains(&prefix)) {
        Ok(Value::from(raw))
    } else {
        Err(invalid(&value.encode_utf16().collect::<Vec<_>>()))
    }
}

/// The error, with the value as `JSON.stringify` prints it: a lone surrogate as `\udxxx`.
fn invalid(units: &[u16]) -> String {
    let quoted: String = char::decode_utf16(units.iter().copied())
        .map(|unit| match unit {
            // INFALLIBLE: serializing a `char` cannot fail; serde_json escapes as JSON.stringify does.
            Ok(c) => serde_json::to_string(&c)
                .map(|q| q[1..q.len() - 1].to_string())
                .unwrap_or_default(),
            Err(e) => format!("\\u{:04x}", e.unpaired_surrogate()),
        })
        .collect();
    format!(
        "Invalid TRUST_PROXY value \"{quoted}\": expected 'false', 'true', a non-negative integer hop count \
         (1-{MAX_TRUST_PROXY_HOPS}, preferred — e.g. TRUST_PROXY=1), or a single IP/CIDR (e.g. 10.0.0.0/8)."
    )
}

/// Port of `parseTrustProxy` (`apps/api/src/common/trust-proxy.ts:23`).
///
/// `value?.trim()`: `undefined` and `null` give `false`; any other non-string throws V8's
/// `TypeError` (the bridge flattens `String` objects and `{ trim }` objects to plain data first).
pub fn parse_trust_proxy(value: Value) -> Result<Value, String> {
    match &value {
        Value::String(s) => parse(s),
        Value::Null => Ok(Value::Bool(false)),
        v if crate::js::is_undefined(v) => Ok(Value::Bool(false)),
        // A lone surrogate (`$utf16`) is never a JS space, digit or IP character: always refused.
        v => match crate::js::string_units(v) {
            Some(units) => Err(invalid(&units)),
            None => Err("TypeError: value?.trim is not a function".to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> Result<Value, String> {
        parse_trust_proxy(Value::from(s))
    }

    #[test]
    fn hop_counts_and_booleans() {
        assert_eq!(p(" 0100 "), Ok(Value::from(100)));
        assert_eq!(p("000"), Ok(Value::Bool(false)));
        assert!(p("101").is_err() && p(&"9".repeat(40)).is_err() && p("+1").is_err());
        assert_eq!(p("\u{FEFF}TRUE\u{3000}"), Ok(Value::Bool(true)));
        assert!(p("\u{85}1").is_err() && p("\u{0}1").is_err() && p("\u{180E}1").is_err());
    }

    #[test]
    fn addresses_and_prefixes() {
        assert_eq!(p("fe80::1%a-b.c:d"), Ok(Value::from("fe80::1%a-b.c:d")));
        assert_eq!(p("10.0.0.0/08"), Ok(Value::from("10.0.0.0/08")));
        for ok in [
            "1:2:3:4::5:1.2.3.4",
            "1::2:3:4:5:1.2.3.4",
            "1:2:3:4::5:1.2.3.4/64",
        ] {
            assert_eq!(p(ok), Ok(Value::from(ok)), "{ok}");
        }
        for bad in [
            "10.0.0.0/0",
            "::/0",
            "::/00",
            "10.0.0.0/33",
            "::/129",
            "01.2.3.4",
            "1::2::3",
            ":",
        ] {
            assert!(p(bad).is_err(), "{bad}");
        }
        assert!(
            p("x\"\n")
                .unwrap_err()
                .contains(r#"value "x\"\n": expected"#)
        );
    }

    #[test]
    fn non_strings() {
        assert_eq!(parse_trust_proxy(Value::Null), Ok(Value::Bool(false)));
        assert_eq!(
            parse_trust_proxy(crate::js::undefined()),
            Ok(Value::Bool(false))
        );
        assert!(
            parse_trust_proxy(Value::from(1))
                .unwrap_err()
                .starts_with("TypeError: ")
        );
        let lone = parse_trust_proxy(crate::js::utf16_string(&[0x31, 0xD800])).unwrap_err();
        assert!(
            lone.starts_with(r#"Invalid TRUST_PROXY value "1\ud800": "#),
            "{lone}"
        );
    }
}
