# Timezone data: jiff vs the original's ICU

Checked 2026-12-22 for the `packages/types/src/time.ts` port (`rust/time-rs`).

## Sources

| Side | Engine | tzdata |
|---|---|---|
| Original | Node v26.15.1, ICU 78.3 | 2026e |
| Port | `jiff` 1.1.1 + `jiff-tzdb` 1.0.0 (`tzdb-bundle-always`) | 2026f |

## Method

For each of the 598 names in `jiff::tz::db().available()`, sample the UTC offset every 15 days
from 1800-01-01 to 2041-01-01 on both sides and hash the sequence (scratch tool `tzcmp`).
Node side reads `Intl.DateTimeFormat('en-CA', {timeZone, hourCycle: 'h23', era})` parts and
computes `Date.UTC(parts) - t`.

## Result

- 595 of 598 zones give identical offsets at every sample.
- `Factory`: ICU rejects it (`RangeError: Invalid time zone specified: Factory`); jiff accepts it.
  The port must reject it too.
- `America/Havana` and its alias `Cuba`: 9 samples differ, 2026-11-10 to 2027-03-10. tzdata 2026f
  keeps Cuba on UTC-04 that winter; 2026e (the original's ICU) has UTC-05. This is a data-version
  difference, not logic. No recorded case uses these zones. The port keeps jiff's newer data;
  the user is told (not a known-diff: no case differs).

## Other facts the port relies on

- Machine zone: ICU reports `Asia/Kuala_Lumpur`; jiff `TimeZone::system()` reports
  `Asia/Singapore`. Same offsets (both in the 595).
- V8 local-to-UTC for strings without an offset uses ICU `getOffsetFromLocal(FORMER, FORMER)`,
  which equals jiff's `Disambiguation::Compatible` (gap: earlier offset; fold: earlier instant).
- ICU accepts names case-insensitively, legacy aliases (`US/Eastern`, `Asia/Calcutta`, `EST`,
  `EST5EDT`, `SystemV/AST4`, `America/Argentina/ComodRivadavia`) and offset strings `+05:00`,
  `+0500`, `+05`, `-03:30`. It rejects `Z`, `+05:00:00`, `Etc/Unknown`, `Mars/Base`, `""`.
