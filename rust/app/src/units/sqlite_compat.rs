//! Rust side of `apps/api/src/common/sqlite-compat.ts` (ADR-030).
//!
//! The gated port `rust/sqlite-compat-rs/src/port.rs` compiled in, for the services ported in
//! wave 7 (activity, analytics, briefing, habits, search, tasks). It uses `crate::js`, declared
//! in `main.rs`. `decodeJsonValue` is not bridged (generic over `T`); the first service that
//! needs it ports it next to its own types.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the service ports in wave 7; not routed yet"
    )
)]

#[path = "../../../sqlite-compat-rs/src/port.rs"]
pub mod port;

#[cfg(test)]
mod app_tests {
    use super::port::*;
    use serde_json::{Value, json};

    #[test]
    fn round_trips_a_stored_number_array() {
        let stored = encode_number_array(vec![1.0, 2.5, -0.0], true).unwrap();
        assert_eq!(stored, Value::String("[1,2.5,0]".into()));
        assert_eq!(decode_number_array(stored), Ok(vec![1.0, 2.5, 0.0]));
        assert_eq!(
            is_sqlite_database_url(json!("file:C:/data/myday.db")),
            Ok(true)
        );
        assert_eq!(
            contains_insensitive(json!("Task"), true),
            Ok(json!({ "contains": "Task" }))
        );
        assert_eq!(
            encode_json_value(json!({ "a": [1, null] }), true),
            Ok(json!("{\"a\":[1,null]}"))
        );
    }
}
