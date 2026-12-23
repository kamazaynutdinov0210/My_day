//! The Rust port of `apps/api/src/common/api-response.ts`.
//!
//! `paginated` stays in TypeScript (generic over `T`); the app glue has a generic version.

#![forbid(unsafe_code)]

use serde_json::{Value, json};

use crate::js;

/// `DEFAULT_PAGE_SIZE`.
pub const DEFAULT_PAGE_SIZE: f64 = 20.0;
/// `MAX_PAGE_SIZE`.
pub const MAX_PAGE_SIZE: f64 = 100.0;

/// Port of `parsePaging` (`apps/api/src/common/api-response.ts:12`).
pub fn parse_paging(page: Option<Value>, page_size: Option<Value>) -> Result<Value, String> {
    let (page, page_size) = paging(page.as_ref(), page_size.as_ref());
    Ok(json!({ "page": js::number(page), "pageSize": js::number(page_size) }))
}

/// `parsePaging` as `(page, pageSize)`.
pub fn paging(page: Option<&Value>, page_size: Option<&Value>) -> (f64, f64) {
    // `Number.isInteger(n) && n >= 1`, with `Number(undefined)` for a missing argument.
    let read = |value: Option<&Value>| {
        let n = value.map_or(f64::NAN, to_number);
        (n.is_finite() && n.fract() == 0.0 && n >= 1.0).then_some(n)
    };
    let page_size = read(page_size).map_or(DEFAULT_PAGE_SIZE, |n| n.min(MAX_PAGE_SIZE));
    (read(page).unwrap_or(1.0), page_size)
}

/// `Number(value)`.
fn to_number(value: &Value) -> f64 {
    match value {
        Value::Null => 0.0,
        Value::Bool(b) => f64::from(u8::from(*b)),
        _ => js::as_number(value)
            .or_else(|| date_ms(value))
            .unwrap_or_else(|| string_to_number(&to_text(value))),
    }
}

/// The time value of a valid `Date`; an invalid one is NaN, as its text is.
fn date_ms(value: &Value) -> Option<f64> {
    let date: jiff::Timestamp = value.get("$date")?.as_str()?.parse().ok()?;
    Some(date.as_millisecond() as f64)
}

/// `String(value)` as far as `Number()` can tell apart: anything whose text is never numeric (an
/// object, a date, `true`) is `[object]`, and a lone surrogate is U+FFFD.
fn to_text(value: &Value) -> String {
    if let Some(n) = js::as_number(value) {
        return js::number_to_string(n);
    }
    if let Some(units) = js::string_units(value) {
        return String::from_utf16_lossy(&units);
    }
    // `Array.prototype.join`, also for a Uint8Array: undefined and null become "".
    if let Some(items) = value.as_array().or_else(|| value.get("$bytes")?.as_array()) {
        let text = |v| match v {
            &Value::Null => String::new(),
            v if js::is_undefined(v) => String::new(),
            v => to_text(v),
        };
        return items.iter().map(text).collect::<Vec<_>>().join(",");
    }
    if let Some(bytes) = value.get("$buffer").and_then(Value::as_array) {
        let byte = |b: &Value| b.as_u64().and_then(|b| u8::try_from(b).ok());
        return String::from_utf8_lossy(&bytes.iter().filter_map(byte).collect::<Vec<_>>()).into();
    }
    let bigint = value.get("$bigint").and_then(Value::as_str);
    bigint.unwrap_or("[object]").to_owned()
}

/// `StringToNumber`: trimmed decimal or `Infinity`, or `0x`/`0o`/`0b` digits; else NaN.
fn string_to_number(text: &str) -> f64 {
    // JS trims U+FEFF but not U+0085; the rest of its set is Unicode's White_Space.
    let text = text.trim_matches(|c: char| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()));
    if text.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [("0x", 16), ("0o", 8), ("0b", 2)] {
        if let Some(digits) = text.to_ascii_lowercase().strip_prefix(prefix) {
            return radix_integer(digits, radix);
        }
    }
    // Rust's float grammar is JS's plus `inf`, `nan` and any letter case of `infinity`.
    let decimal = |b: u8| b.is_ascii_digit() || b".eE+-".contains(&b);
    if text.bytes().all(decimal) || text.trim_start_matches(['+', '-']) == "Infinity" {
        return text.parse().unwrap_or(f64::NAN);
    }
    f64::NAN
}

/// The digits of a `0x`/`0o`/`0b` literal, rounded to the nearest double.
fn radix_integer(digits: &str, radix: u32) -> f64 {
    if digits.is_empty() || !digits.chars().all(|c| c.is_digit(radix)) {
        return f64::NAN;
    }
    let step = |n: f64, c: char| n * f64::from(radix) + f64::from(c.to_digit(radix).unwrap_or(0));
    // Past 2^128 the sum rounds at each digit instead of once.
    u128::from_str_radix(digits, radix)
        .map_or_else(|_| digits.chars().fold(0.0, step), |n| n as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_query_values_like_number() {
        let page = |v: Value| parse_paging(Some(v.clone()), Some(v)).unwrap();
        assert_eq!(page(json!(" 3 ")), json!({ "page": 3, "pageSize": 3 }));
        assert_eq!(page(json!("0x10")), json!({ "page": 16, "pageSize": 16 }));
        assert_eq!(
            page(json!(["1", "2"])),
            json!({ "page": 1, "pageSize": 20 })
        );
        assert_eq!(page(json!("500")), json!({ "page": 500, "pageSize": 100 }));
        assert_eq!(
            parse_paging(None, None).unwrap(),
            json!({ "page": 1, "pageSize": 20 })
        );
    }

    #[test]
    fn takes_only_js_number_text() {
        for (text, n) in [
            ("5.e1", 50.0),
            (".5e1", 5.0),
            ("+7", 7.0),
            ("\u{feff}6", 6.0),
        ] {
            assert_eq!(string_to_number(text), n, "{text}");
        }
        for text in [
            "+-7",
            "0x+5",
            "0x",
            ".",
            "e5",
            "inf",
            "nan",
            "infinity",
            "--Infinity",
            "\u{85}9",
        ] {
            assert!(string_to_number(text).is_nan(), "{text}");
        }
        assert_eq!(string_to_number("-Infinity"), f64::NEG_INFINITY);
    }
}
