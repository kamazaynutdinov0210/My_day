//! Rust side of `apps/api/src/common/api-response.ts` (ADR-031).
//!
//! `parsePaging` is the gated port `rust/api-response-rs/src/port.rs`, compiled in; it uses
//! `crate::js`, declared in `main.rs`. `paginated` is not bridged (generic over `T`), so it is
//! written here and checked against the original's output in the tests.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the list routes ported in wave 7; not routed yet"
    )
)]

use serde::Serialize;
use serde_json::{Value, json};

#[path = "../../../api-response-rs/src/port.rs"]
mod port;

/// `parsePaging`'s result. JS numbers: a page can be any whole number a double holds, so `skip`,
/// `(page - 1) * pageSize`, can pass `i64::MAX`. The original answers 500 there: a list route must
/// check the range, since `as i64` would saturate and give an empty 200.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Paging {
    pub page: f64,
    pub page_size: f64,
}

/// `parsePaging` on `?page` and `?pageSize` as the query parser gives them: a string, an array for
/// a repeated key, or `None` when absent. Express 5's default parser (`querystring`) never nests:
/// `page[a]=1` is a key named `page[a]`.
pub fn parse_paging(page: Option<&Value>, page_size: Option<&Value>) -> Paging {
    let read = |value: Option<&Value>| value.map(without_objects);
    let (page, page_size) = port::paging(read(page).as_ref(), read(page_size).as_ref());
    Paging { page, page_size }
}

/// The port reads `{"$date": …}` and the like as the bridge's markers. Should a caller ever pass a
/// client's object, it must not count as one: objects are never numeric, so empty ones stand in.
fn without_objects(value: &Value) -> Value {
    match value {
        Value::Object(_) => json!({}),
        Value::Array(items) => items.iter().map(without_objects).collect(),
        _ => value.clone(),
    }
}

/// `paginated`: `{ success, data, meta: { pagination } }`. `page_size` is never 0
/// ([`parse_paging`] and the list DTOs give at least 1).
pub fn paginated<T: Serialize>(
    items: &[T],
    paging: Paging,
    total_items: i64,
) -> serde_json::Result<Value> {
    let total_pages = (total_items as f64 / paging.page_size).ceil().max(1.0);
    Ok(json!({
        "success": true,
        "data": serde_json::to_value(items)?,
        "meta": { "pagination": {
            "page": whole_number(paging.page),
            "pageSize": whole_number(paging.page_size),
            "totalItems": total_items,
            "totalPages": whole_number(total_pages),
        } },
    }))
}

/// A whole number as `JSON.stringify` prints it. serde_json writes an `f64` from 2^53 up as
/// `9007199254740992.0` or `1e+16`; JS prints the shortest digits padded with zeros. A page past
/// `u64` never gets a response (its `skip` overflows).
fn whole_number(n: f64) -> Value {
    let digits = crate::js::number_to_string(n);
    digits.parse::<u64>().map_or_else(|_| json!(n), Value::from)
}

#[cfg(test)]
mod app_tests {
    use super::*;

    /// As `paginated.mjs` hashes it: line endings do not count.
    fn source_sha1(source: &str) -> String {
        use sha1::Digest as _;
        let hash = sha1::Sha1::digest(source.replace("\r\n", "\n"));
        hash.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn paging(page: f64, page_size: f64) -> Paging {
        Paging { page, page_size }
    }

    #[test]
    fn parses_query_values() {
        let read = |page: Value, size: Value| parse_paging(Some(&page), Some(&size));
        assert_eq!(parse_paging(None, None), paging(1.0, 20.0));
        assert_eq!(read(json!("3"), json!("500")), paging(3.0, 100.0));
        assert_eq!(read(json!("abc"), json!("-4")), paging(1.0, 20.0));
        assert_eq!(read(json!(["5"]), json!(["5", "6"])), paging(5.0, 20.0));
    }

    /// `Number({ $bigint: '5' })` is NaN.
    #[test]
    fn client_objects_are_not_bridge_markers() {
        for marker in [
            json!({ "$bigint": "5" }),
            json!({ "$num": "Infinity" }),
            json!({ "$date": "1970-01-01T00:00:00.005Z" }),
            json!({ "$bytes": ["5"] }),
            json!([{ "$utf16": [53] }]),
        ] {
            assert_eq!(
                parse_paging(Some(&marker), Some(&marker)),
                paging(1.0, 20.0)
            );
        }
    }

    /// Expected text: `JSON.stringify(paginated(...))` from
    /// `node rust/app/tests/api-response/paginated.mjs`.
    #[test]
    fn paginated_matches_the_original_byte_for_byte() {
        let golden: Value =
            serde_json::from_str(include_str!("../../tests/api-response/paginated.json")).unwrap();
        let source = include_str!("../../../../apps/api/src/common/api-response.ts");
        assert_eq!(
            golden["sourceSha1"],
            source_sha1(source),
            "the original changed: record again"
        );
        let cases = golden["cases"].as_array().unwrap();
        assert!(cases.len() > 300);
        for case in cases {
            let items = case["items"].as_array().unwrap();
            let n = |key: &str| case[key].as_f64().unwrap();
            let total = case["totalItems"].as_i64().unwrap();
            let body = paginated(items, paging(n("page"), n("pageSize")), total).unwrap();
            assert_eq!(body.to_string(), case["json"].as_str().unwrap(), "{case}");
        }
    }
}
