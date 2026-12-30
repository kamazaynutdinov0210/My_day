//! The Rust port of `apps/api/src/common/filters/http-exception.filter.ts`.
//!
//! `rust-anything diff` checks behavior against what the source recorded.

#![forbid(unsafe_code)]

use serde_json::{Map, Value};

/// `CODES` from the original: error code per HTTP status.
fn code_for_status(status: f64) -> Option<&'static str> {
    // `CODES[status]` looks the key up as `String(status)`, so only these exact integers match.
    const CODES: [(f64, &str); 7] = [
        (400.0, "VALIDATION_ERROR"),
        (401.0, "UNAUTHORIZED"),
        (403.0, "FORBIDDEN"),
        (404.0, "NOT_FOUND"),
        (409.0, "CONFLICT"),
        (413.0, "PAYLOAD_TOO_LARGE"),
        (429.0, "RATE_LIMITED"),
    ];
    CODES
        .iter()
        .find(|(s, _)| *s == status)
        .map(|(_, code)| *code)
}

/// JS truthiness of a JSON value.
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Port of `clientStatusForUnknownException` (`apps/api/src/common/filters/http-exception.filter.ts:27`).
pub fn client_status_for_unknown_exception(
    exception: serde_json::Value,
) -> Result<Option<f64>, String> {
    // `!exception || typeof exception !== 'object'`: arrays are objects too.
    if !truthy(&exception) {
        return Ok(None);
    }
    let get = |key: &str| -> Option<&Value> {
        match &exception {
            Value::Object(map) => map.get(key),
            // Arrays (and primitives) have no `type`/`status`/`statusCode`.
            _ => None,
        }
    };
    if !matches!(exception, Value::Object(_) | Value::Array(_)) {
        return Ok(None);
    }
    if get("type").and_then(Value::as_str) == Some("entity.too.large") {
        return Ok(Some(413.0));
    }
    let status = match get("status").and_then(Value::as_f64) {
        Some(s) => Some(s),
        None => get("statusCode").and_then(Value::as_f64),
    };
    Ok(status.filter(|s| *s >= 400.0 && *s < 500.0))
}

/// ECMAScript `Number::toString` (radix 10).
fn js_number_to_string(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if x < 0.0 {
        return format!("-{}", js_number_to_string(-x));
    }
    // Shortest round-trip digits: `d.ddddde<exp>`.
    let sci = format!("{x:e}");
    let (mantissa, exp) = sci.split_once('e').unwrap_or((&sci, "0"));
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let k = digits.len() as i32;
    let n = exp.parse::<i32>().unwrap_or(0) + 1;
    if k <= n && n <= 21 {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        let sign = if e >= 0 { "+" } else { "-" };
        let (first, rest) = digits.split_at(1);
        if rest.is_empty() {
            format!("{first}e{sign}{}", e.abs())
        } else {
            format!("{first}.{rest}e{sign}{}", e.abs())
        }
    }
}

/// `String(element)` as `Array.prototype.join` applies it: null and undefined become "".
fn join_element(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => js_number_to_string(n.as_f64().unwrap_or(f64::NAN)),
        Value::String(s) => s.clone(),
        Value::Array(items) => join(items, ","),
        Value::Object(_) => "[object Object]".into(),
    }
}

fn join(items: &[Value], sep: &str) -> String {
    items.iter().map(join_element).collect::<Vec<_>>().join(sep)
}

/// Port of `buildErrorBody` (`apps/api/src/common/filters/http-exception.filter.ts:35`).
pub fn build_error_body(
    status: f64,
    payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let empty = Map::new();
    // `typeof payload === 'object' && payload !== null`; an array has no `message`/`code`/`details` keys.
    let obj = match &payload {
        Value::Object(map) => map,
        _ => &empty,
    };
    let raw_message = match &payload {
        Value::String(_) => Some(&payload),
        _ => obj.get("message"),
    };
    let message = match raw_message {
        Some(Value::Array(items)) => join(items, ", "),
        Some(Value::String(s)) => s.clone(),
        _ if status >= 500.0 => "Internal server error".into(),
        _ => "Request failed".into(),
    };
    let code = match obj.get("code") {
        Some(Value::String(s)) => s.clone(),
        _ => code_for_status(status).unwrap_or("INTERNAL_ERROR").into(),
    };

    let mut error = Map::new();
    error.insert("code".into(), Value::String(code));
    error.insert("message".into(), Value::String(message));
    if let Some(details @ Value::Array(_)) = obj.get("details") {
        error.insert("details".into(), details.clone());
    }
    let mut body = Map::new();
    body.insert("success".into(), Value::Bool(false));
    body.insert("error".into(), Value::Object(error));
    Ok(Value::Object(body))
}

#[cfg(test)]
mod tests {
    use super::js_number_to_string as s;

    #[test]
    fn js_number_strings() {
        assert_eq!(s(1.5), "1.5");
        assert_eq!(s(-0.0), "0");
        assert_eq!(s(1e21), "1e+21");
        assert_eq!(s(1e20), "100000000000000000000");
        assert_eq!(s(1e-7), "1e-7");
        assert_eq!(s(1.5e-7), "1.5e-7");
        assert_eq!(s(0.000001), "0.000001");
        assert_eq!(s(123.456), "123.456");
        assert_eq!(s(100.0), "100");
        assert_eq!(s(0.1), "0.1");
    }
}
