//! The Rust port of `apps/desktop/src/local-proxy.ts`.
//!
//! `isForeignApiOrigin` is ported here and recorded. `startLocalProxy` is not: the final exe serves
//! the API and the web build from one embedded Axum server, so its behavior (foreign-Origin 403,
//! local token and forwarded headers on `/api`) is the Axum layer in
//! `rust/app/src/units/local_proxy.rs`, which compiles this file in (user decision 2026-12-22).

#![forbid(unsafe_code)]

use super::js::{as_number, is_undefined, string_units};
use serde_json::Value;

/// JS truthiness of a value received from JS.
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::String(s) => !s.is_empty(),
        Value::Number(_) => as_number(v).is_some_and(|n| n != 0.0),
        Value::Array(_) => true,
        Value::Object(o) => {
            if is_undefined(v) {
                false
            } else if let Some(n) = as_number(v) {
                n != 0.0 && !n.is_nan()
            } else if let Some(units) = string_units(v) {
                !units.is_empty()
            } else if let Some(b) = o.get("$bigint").filter(|_| o.len() == 1) {
                b.as_str() != Some("0")
            } else {
                true
            }
        }
    }
}

/// The check on plain header text, for the Axum layer: `None` is a missing Origin.
pub fn is_foreign_origin(origin: Option<&str>, proxy_origin: &str) -> bool {
    match origin {
        None | Some("") => false,
        Some(o) => o != proxy_origin,
    }
}

/// Port of `isForeignApiOrigin` (`apps/desktop/src/local-proxy.ts:27`).
pub fn is_foreign_api_origin(
    origin_header: serde_json::Value,
    proxy_origin: String,
) -> Result<bool, String> {
    if !truthy(&origin_header) {
        return Ok(false);
    }
    // `originHeader[0]`: a hole or an empty array reads as undefined, never equal to a string.
    let origin = match &origin_header {
        Value::Array(items) => items.first(),
        other => Some(other),
    };
    let proxy: Vec<u16> = proxy_origin.encode_utf16().collect();
    Ok(origin
        .and_then(string_units)
        .is_none_or(|units| units != proxy))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn matches_the_vitest_cases() {
        let origin = "http://127.0.0.1:54321";
        let check = |v: Value| is_foreign_api_origin(v, origin.to_string()).unwrap();
        assert!(!check(super::super::js::undefined()));
        assert!(!check(json!(origin)));
        assert!(check(json!("https://evil.example")));
        assert!(check(json!("http://127.0.0.1:9999")));
        assert!(check(json!("null")));
        assert!(!check(json!("")));
        assert!(check(json!([])));
        assert!(!check(json!([origin, "x"])));
        assert!(check(json!(["x", origin])));
    }

    #[test]
    fn plain_header_check() {
        let origin = "http://127.0.0.1:1";
        assert!(!is_foreign_origin(None, origin));
        assert!(!is_foreign_origin(Some(""), origin));
        assert!(!is_foreign_origin(Some(origin), origin));
        assert!(is_foreign_origin(Some("http://127.0.0.1:1, x"), origin));
    }
}
