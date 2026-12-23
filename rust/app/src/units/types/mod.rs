//! Rust wire types for `packages/types/src/{common,enums}.ts`.
//!
//! The TS files hold only interfaces and `as const` arrays (no functions), so there is nothing to
//! bridge or record. These types serialize to the same JSON the TS types describe, and the tests
//! check them against the TS source so a change on either side fails `cargo test`.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by route units as they are ported off the original"
    )
)]

pub mod common;
pub mod enums;
