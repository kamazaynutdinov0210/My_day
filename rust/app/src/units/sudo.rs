//! Rust side of `apps/api/src/common/sudo.ts`: how long a step-up ("sudo") verification lasts.
//!
//! rust-anything cannot bridge `isSudoFresh` (it checks `instanceof Date`), so there is no unit
//! crate: the tests replay `tests/sudo/sudo.json`, recorded from the original by
//! `tests/sudo/sudo.mjs`. The original also takes a date string, but every caller passes Prisma's
//! `DateTime?`, so this takes epoch milliseconds, and an unparsable date cannot be expressed.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the auth and guards port in wave 6; not routed yet"
    )
)]

/// `SUDO_FRESH_MS`: ten minutes.
pub const SUDO_FRESH_MS: i64 = 10 * 60_000;

/// Milliseconds since 1970, as Prisma stores a `DateTime` in SQLite. A type of its own because plain
/// integers in seconds would stretch the window to a week.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EpochMs(pub i64);

/// `isSudoFresh`: verified at most [`SUDO_FRESH_MS`] ago, both ends included. `None` (never
/// verified) and a time after `now` are not fresh.
pub fn is_sudo_fresh(sudo_verified_at: Option<EpochMs>, now: EpochMs) -> bool {
    sudo_verified_at
        .and_then(|at| now.0.checked_sub(at.0))
        .is_some_and(|age| (0..=SUDO_FRESH_MS).contains(&age))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha1::Digest as _;

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Golden {
        source_sha1: String,
        fresh_ms: i64,
        rows: Vec<(Option<i64>, i64, bool)>,
    }

    #[test]
    fn matches_the_recorded_original() {
        let golden: Golden =
            serde_json::from_str(include_str!("../../tests/sudo/sudo.json")).unwrap();
        // As `sudo.mjs` hashes it: line endings do not count.
        let source = include_str!("../../../../apps/api/src/common/sudo.ts").replace("\r\n", "\n");
        let hash = sha1::Sha1::digest(source);
        let hash: String = hash.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            golden.source_sha1, hash,
            "the original changed: record again"
        );
        assert_eq!(golden.fresh_ms, SUDO_FRESH_MS);
        assert!(golden.rows.len() > 600);
        for (at, now, fresh) in golden.rows {
            let result = is_sudo_fresh(at.map(EpochMs), EpochMs(now));
            assert_eq!(result, fresh, "at {at:?}, now {now}");
        }
    }

    #[test]
    fn extreme_times_are_not_fresh() {
        let (min, max) = (EpochMs(i64::MIN), EpochMs(i64::MAX));
        assert!(!is_sudo_fresh(Some(min), max));
        assert!(!is_sudo_fresh(Some(max), min));
    }
}
