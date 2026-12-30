//! Rust side of `apps/api/src/common/transforms.ts`: `toArray`, the `@Transform` of the list
//! queries' repeated keys (`?status=A&status=B`) in `tasks`, `notes`, `calendar` and
//! `notifications` (`dto/list-*.query.ts`).
//!
//! The logic is the gated port (`rust/transforms-validation-rs/src/port.rs`, compiled in by
//! `validation`): nothing for a missing key, `null` or `''`; an array as it is; any other value
//! wrapped in a one-item array. `to_array` takes the value as the query parser gave it.
//! `query_values` is the same rule for a key's raw values in order, assuming Express's parser
//! (a repeated key is an array, a single one a string), which is the query parser's job (wave 2).
//! Express 5.2.1 (apps/api) uses its default `simple` parser, `querystring.parse`, unchanged by
//! Nest and `app.setup.ts` (checked 2026-12-23): `status=A&status=B` is `["A","B"]`, `status` alone
//! `""`, and `status[a]=1` a plain key. `to_array` cannot keep a lone surrogate in an object key
//! (serde keys are UTF-8); such a value never reaches `toArray` from that parser.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the list queries of the wave 2 routes (tasks, notes, calendar, notifications)"
    )
)]

use super::validation::port;
use serde_json::Value;

/// `toArray({ value })` on a parsed query value (`$undefined` marker for a missing key).
pub(crate) fn to_array(value: &Value) -> Value {
    port::to_array_value(value)
}

/// `toArray` on the values one query key had: none is `undefined`, one is a string, more are an
/// array. `None` is `undefined`.
pub(crate) fn query_values(values: &[String]) -> Option<Vec<String>> {
    match values {
        [] => None,
        [one] if one.is_empty() => None,
        _ => Some(values.to_vec()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn matches_the_gated_scenario_runs() {
        // cases.jsonl: toArray('') and toArray(null) are undefined, 'a' is ['a'], [''] stays.
        assert!(crate::js::is_undefined(&to_array(&json!(""))));
        assert!(crate::js::is_undefined(&to_array(&Value::Null)));
        assert_eq!(to_array(&json!("TODO")), json!(["TODO"]));
        assert_eq!(to_array(&json!([""])), json!([""]));
        let strings = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(query_values(&[]), None);
        assert_eq!(query_values(&strings(&[""])), None);
        assert_eq!(query_values(&strings(&["TODO"])), Some(strings(&["TODO"])));
        assert_eq!(query_values(&strings(&["", ""])), Some(strings(&["", ""])));
    }
}
