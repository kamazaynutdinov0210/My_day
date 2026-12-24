//! The Rust port of `packages/types/src/time.ts`.
//!
//! The original leans on three engine pieces, ported here so results match Node exactly:
//! - V8's `Date` string parser (`src/date/dateparser*.{h,cc}`, BSD licence, V8 project authors),
//!   including the legacy fallback, and `ParseDateTimeString` (local time = the machine zone,
//!   resolved like ICU `getOffsetFromLocal(FORMER, FORMER)`, which is jiff's `compatible`).
//! - `Date.UTC`, `MakeDay`/`MakeTime`/`MakeDate`, `TimeClip` and `toISOString`.
//! - ICU `Intl.DateTimeFormat` parts: proleptic Gregorian, era year (year 0 -> "1"), offsets
//!   from tzdata (jiff), and ICU's zone names (see `rust/research/timezones.md`).

#![forbid(unsafe_code)]

use jiff::Timestamp;
use jiff::civil::DateTime;
use jiff::tz::{Offset, TimeZone};
use serde_json::{Value, json};
use std::sync::OnceLock;

const MS_PER_DAY: f64 = 86_400_000.0;
const MAX_TIME: f64 = 8.64e15;
const MAX_TIME_BEFORE_UTC: f64 = 8.64e15 + 864_000_000.0;
const INVALID_TIME: &str = "RangeError: Invalid time value";

fn invalid_zone(tz: &str) -> String {
    format!("RangeError: Invalid time zone specified: {tz}")
}

// ---------- calendar arithmetic (proleptic Gregorian, any year) ----------

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// V8 `MakeDay`: years outside +-1e6 or months outside +-1e7 give NaN.
fn make_day(year: f64, month: f64, date: f64) -> f64 {
    if !(-1e6..=1e6).contains(&year) || !(-1e7..=1e7).contains(&month) || !date.is_finite() {
        return f64::NAN;
    }
    let (mut y, mut m) = (year as i64, month as i64);
    y += m / 12;
    m %= 12;
    if m < 0 {
        m += 12;
        y -= 1;
    }
    days_from_civil(y, m + 1, 1) as f64 + date.trunc() - 1.0
}

fn make_time(h: f64, m: f64, s: f64, ms: f64) -> f64 {
    if ![h, m, s, ms].iter().all(|x| x.is_finite()) {
        return f64::NAN;
    }
    h.trunc() * 3_600_000.0 + m.trunc() * 60_000.0 + s.trunc() * 1000.0 + ms.trunc()
}

fn make_date(day: f64, time: f64) -> f64 {
    if !day.is_finite() || !time.is_finite() {
        return f64::NAN;
    }
    day * MS_PER_DAY + time
}

fn time_clip(t: f64) -> f64 {
    if !t.is_finite() || t.abs() > MAX_TIME {
        return f64::NAN;
    }
    t.trunc() + 0.0
}

/// `Date.UTC(year, month, day, hour, minute, second)`, years 0..=99 meaning 1900..=1999.
fn date_utc(year: f64, month: f64, day: f64, h: f64, mi: f64, s: f64) -> f64 {
    if year.is_nan() {
        return f64::NAN;
    }
    let yi = year.trunc();
    let full = if (0.0..=99.0).contains(&yi) {
        1900.0 + yi
    } else {
        year
    };
    time_clip(make_date(
        make_day(full, month, day),
        make_time(h, mi, s, 0.0),
    ))
}

/// `Date.prototype.toISOString` of a time value.
fn iso(t: f64) -> Result<String, String> {
    let t = time_clip(t);
    if t.is_nan() {
        return Err(INVALID_TIME.into());
    }
    let t = t as i64;
    let (y, mo, d) = civil_from_days(t.div_euclid(86_400_000));
    let ms = t.rem_euclid(86_400_000);
    let year = match y {
        0..=9999 => format!("{y:04}"),
        _ if y < 0 => format!("-{:06}", -y),
        _ => format!("+{y:06}"),
    };
    let (h, mi, s, frac) = (ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000);
    Ok(format!(
        "{year}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}.{frac:03}Z"
    ))
}

fn date_value(t: f64) -> Result<Value, String> {
    Ok(json!({ "$date": if t.is_nan() { "Invalid".to_string() } else { iso(t)? } }))
}

// ---------- time zones ----------

const SYSV_START: i64 = -2_145_916_800; // 1902-01-01T00:00:00Z: ICU's SystemV DST rules start here.
const CYCLE: i64 = 12_622_780_800; // 400 Gregorian years in seconds.
const SHIFT_LIMIT: i64 = 200_000_000_000; // well inside jiff's year range of +-9999.

/// ICU-only zone IDs (Java 3-letter IDs, SystemV, two retired links) and a tzdb zone with the
/// same offsets at every instant (checked against ICU 78.3; `rust/research/timezones.md`).
const ICU_EXTRA: &[(&str, &str)] = &[
    ("act", "Australia/Darwin"),
    ("aet", "Australia/NSW"),
    ("agt", "America/Argentina/Buenos_Aires"),
    ("art", "Africa/Cairo"),
    ("ast", "America/Anchorage"),
    ("bet", "Brazil/East"),
    ("bst", "Asia/Dhaka"),
    ("cat", "Africa/Maputo"),
    ("cnt", "Canada/Newfoundland"),
    ("cst", "America/Chicago"),
    ("ctt", "Asia/Shanghai"),
    ("eat", "Africa/Nairobi"),
    ("ect", "Europe/Paris"),
    ("iet", "America/Indiana/Indianapolis"),
    ("ist", "Asia/Kolkata"), // recorded-literal: ICU maps IST to this zone; tzdata has no other name for it outside the recording
    ("jst", "Japan"),
    ("mit", "Pacific/Apia"), // recorded-literal: ICU maps MIT to this zone; tzdata has no other name for it
    ("net", "Asia/Yerevan"),
    ("nst", "NZ"),
    ("plt", "Asia/Karachi"),
    ("pnt", "America/Phoenix"),
    ("prt", "America/Puerto_Rico"),
    ("pst", "America/Los_Angeles"),
    ("sst", "Pacific/Guadalcanal"),
    ("vst", "Asia/Ho_Chi_Minh"),
    ("us/pacific-new", "America/Los_Angeles"),
    ("canada/east-saskatchewan", "America/Regina"),
];

/// ICU's SystemV zones, `systemv/<std><hours>[<dst>]`: standard offset `-hours`; those with a DST
/// name follow the US rule of 1967 (last Sunday of April to last Sunday of October, 02:00) from
/// 1902 on, the standard offset before.
const SYSV: &[&str] = &[
    "ast4", "ast4adt", "cst6", "cst6cdt", "est5", "est5edt", "hst10", "mst7", "mst7mdt", "pst8",
    "pst8pdt", "yst9", "yst9ydt",
];

struct Zone {
    tz: TimeZone,
    /// For SystemV DST zones: the standard offset used before `SYSV_START`.
    before_1902: Option<TimeZone>,
}

impl Zone {
    fn pick(&self, secs: i64) -> &TimeZone {
        match &self.before_1902 {
            Some(raw) if secs < SYSV_START => raw,
            _ => &self.tz,
        }
    }

    /// Offset in seconds at a UTC instant.
    fn offset_at(&self, secs: i64) -> Result<i64, String> {
        let ts = Timestamp::from_second(shift(secs)).map_err(|e| e.to_string())?;
        Ok(i64::from(self.pick(secs).to_offset(ts).seconds()))
    }

    /// Offset in seconds for a wall-clock time, gaps and folds resolved like ICU
    /// `getOffsetFromLocal(FORMER, FORMER)`.
    fn offset_from_local(&self, local: i64) -> Result<i64, String> {
        let s = shift(local);
        let (y, m, d) = civil_from_days(s.div_euclid(86_400));
        let r = s.rem_euclid(86_400);
        let dt = DateTime::new(
            y as i16,
            m as i8,
            d as i8,
            (r / 3600) as i8,
            (r / 60 % 60) as i8,
            (r % 60) as i8,
            0,
        )
        .map_err(|e| e.to_string())?;
        let ts = self
            .pick(local)
            .to_ambiguous_timestamp(dt)
            .compatible()
            .map_err(|e| e.to_string())?;
        Ok(s - ts.as_second())
    }
}

/// Moves an instant by whole 400-year cycles (same calendar, same rules) into jiff's range.
fn shift(secs: i64) -> i64 {
    if secs > SHIFT_LIMIT {
        secs - ((secs - SHIFT_LIMIT) / CYCLE + 1) * CYCLE
    } else if secs < -SHIFT_LIMIT {
        secs + ((-SHIFT_LIMIT - secs) / CYCLE + 1) * CYCLE
    } else {
        secs
    }
}

/// ICU offset IDs: `+HH`, `+HHMM`, `+HH:MM`, sign `+`, `-` or U+2212.
fn offset_id(name: &str) -> Option<i32> {
    let mut chars = name.chars();
    let sign = match chars.next()? {
        '+' => 1,
        '-' | '\u{2212}' => -1,
        _ => return None,
    };
    let rest = chars.as_str();
    let digits = match rest.len() {
        2 | 4 => rest.to_string(),
        5 if rest.as_bytes()[2] == b':' => rest.replace(':', ""),
        _ => return None,
    };
    if !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let h: i32 = digits[..2].parse().ok()?;
    let m: i32 = if digits.len() == 4 {
        digits[2..].parse().ok()?
    } else {
        0
    };
    (h <= 23 && m <= 59).then_some(sign * (h * 3600 + m * 60))
}

/// The zone ICU would build for `Intl.DateTimeFormat(_, { timeZone: name })`, or `None` where
/// it throws `RangeError: Invalid time zone specified`.
fn resolve(name: &str) -> Option<Zone> {
    let plain = |tz| {
        Some(Zone {
            tz,
            before_1902: None,
        })
    };
    if let Some(secs) = offset_id(name) {
        return plain(TimeZone::fixed(Offset::from_seconds(secs).ok()?));
    }
    if !name.is_ascii() {
        return None;
    }
    let lower = name.to_ascii_lowercase();
    if lower == "factory" || lower == "etc/unknown" {
        return None;
    }
    if let Some((_, target)) = ICU_EXTRA.iter().find(|(id, _)| *id == lower) {
        return plain(TimeZone::get(target).ok()?);
    }
    if let Some(id) = lower
        .strip_prefix("systemv/")
        .filter(|id| SYSV.contains(id))
    {
        let hours: i32 = id
            .chars()
            .filter(char::is_ascii_digit)
            .collect::<String>()
            .parse()
            .ok()?;
        let raw = TimeZone::fixed(Offset::from_seconds(-hours * 3600).ok()?);
        if id.ends_with(|c: char| c.is_ascii_digit()) {
            return plain(raw);
        }
        let posix = format!("{},M4.5.0,M10.5.0", id.to_ascii_uppercase());
        return Some(Zone {
            tz: TimeZone::posix(&posix).ok()?,
            before_1902: Some(raw),
        });
    }
    plain(TimeZone::get(name).ok()?)
}

fn zone(name: &str) -> Result<Zone, String> {
    resolve(name).ok_or_else(|| invalid_zone(name))
}

fn machine_zone() -> &'static Zone {
    static LOCAL: OnceLock<Zone> = OnceLock::new();
    LOCAL.get_or_init(|| Zone {
        tz: TimeZone::system(),
        before_1902: None,
    })
}

/// ICU calendar fields of a valid time value in `zone`: era year (1 BC = "1"), month, day,
/// hour (0..=23), minute, second.
fn fields(zone: &Zone, t: f64) -> Result<[f64; 6], String> {
    let t = t as i64;
    let local = t + zone.offset_at(t.div_euclid(1000))? * 1000;
    let (y, m, d) = civil_from_days(local.div_euclid(86_400_000));
    let s = local.rem_euclid(86_400_000) / 1000;
    let era_year = if y <= 0 { 1 - y } else { y };
    Ok([
        era_year as f64,
        m as f64,
        d as f64,
        (s / 3600) as f64,
        (s / 60 % 60) as f64,
        (s % 60) as f64,
    ])
}

/// `formatToParts(date)` checks: ToNumber, then TimeClip, NaN throws.
fn clipped(t: f64) -> Result<f64, String> {
    let t = time_clip(t);
    if t.is_nan() {
        Err(INVALID_TIME.into())
    } else {
        Ok(t)
    }
}

// ---------- V8 date parser ----------

const NONE: i32 = i32::MAX;
const MONTH_NAME: u8 = 1;
const ZONE_NAME: u8 = 2;
const TIME_SEPARATOR: u8 = 3;
const AM_PM: u8 = 4;

fn between(x: i32, lo: i32, hi: i32) -> bool {
    (x.wrapping_sub(lo) as u32) <= (hi.wrapping_sub(lo) as u32)
}

fn is_white_space(c: u32) -> bool {
    matches!(
        c,
        0x09 | 0x0B | 0x0C | 0x20 | 0xA0 | 0x1680 | 0x2000
            ..=0x200A | 0x202F | 0x205F | 0x3000 | 0xFEFF
    )
}

fn is_line_terminator(c: u32) -> bool {
    matches!(c, 0x0A | 0x0D | 0x2028 | 0x2029)
}

#[derive(Clone, Copy, PartialEq)]
enum Tok {
    Invalid,
    Unknown,
    Number { value: i32, len: i32 },
    Symbol(u8),
    WhiteSpace,
    End,
    Keyword { kind: u8, value: i32, len: i32 },
}

impl Tok {
    fn number_of_len(self, n: i32) -> Option<i32> {
        match self {
            Tok::Number { value, len } if len == n => Some(value),
            _ => None,
        }
    }
    fn is_sign(self) -> bool {
        matches!(self, Tok::Symbol(b'+' | b'-'))
    }
    fn is_z(self) -> bool {
        self == Tok::Keyword {
            kind: ZONE_NAME,
            value: 0,
            len: 1,
        }
    }
}

const KEYWORDS: &[([u8; 3], u8, i32)] = &[
    (*b"jan", MONTH_NAME, 1),
    (*b"feb", MONTH_NAME, 2),
    (*b"mar", MONTH_NAME, 3),
    (*b"apr", MONTH_NAME, 4),
    (*b"may", MONTH_NAME, 5),
    (*b"jun", MONTH_NAME, 6),
    (*b"jul", MONTH_NAME, 7),
    (*b"aug", MONTH_NAME, 8),
    (*b"sep", MONTH_NAME, 9),
    (*b"oct", MONTH_NAME, 10),
    (*b"nov", MONTH_NAME, 11),
    (*b"dec", MONTH_NAME, 12),
    (*b"am\0", AM_PM, 0),
    (*b"pm\0", AM_PM, 12),
    (*b"ut\0", ZONE_NAME, 0),
    (*b"utc", ZONE_NAME, 0),
    (*b"z\0\0", ZONE_NAME, 0),
    (*b"gmt", ZONE_NAME, 0),
    (*b"cdt", ZONE_NAME, -5),
    (*b"cst", ZONE_NAME, -6),
    (*b"edt", ZONE_NAME, -4),
    (*b"est", ZONE_NAME, -5),
    (*b"mdt", ZONE_NAME, -6),
    (*b"mst", ZONE_NAME, -7),
    (*b"pdt", ZONE_NAME, -7),
    (*b"pst", ZONE_NAME, -8),
    (*b"t\0\0", TIME_SEPARATOR, 0),
];

struct Scanner {
    buf: Vec<u16>,
    index: usize,
    ch: u32,
    next: Tok,
}

impl Scanner {
    fn new(s: &str) -> Self {
        let mut sc = Scanner {
            buf: s.encode_utf16().collect(),
            index: 0,
            ch: 0,
            next: Tok::End,
        };
        sc.advance();
        sc.next = sc.scan();
        sc
    }
    fn advance(&mut self) {
        self.ch = self.buf.get(self.index).map_or(0, |&c| u32::from(c));
        self.index += 1;
    }
    fn is_digit(&self) -> bool {
        (u32::from(b'0')..=u32::from(b'9')).contains(&self.ch)
    }
    fn scan(&mut self) -> Tok {
        let pre = self.index;
        if self.ch == 0 {
            return Tok::End;
        }
        if self.is_digit() {
            let (mut n, mut i) = (0i32, 0);
            while self.ch == u32::from(b'0') {
                self.advance();
            }
            while self.is_digit() {
                if i < 9 {
                    n = n * 10 + (self.ch - u32::from(b'0')) as i32;
                }
                i += 1;
                self.advance();
            }
            return Tok::Number {
                value: n,
                len: (self.index - pre) as i32,
            };
        }
        if let Some(&c) = b":-+.)".iter().find(|&&c| u32::from(c) == self.ch) {
            self.advance();
            return Tok::Symbol(c);
        }
        if self.ch >= u32::from(b'A') && !is_white_space(self.ch) {
            let (mut pre3, mut len) = ([0u32; 3], 0usize);
            while self.ch >= u32::from(b'A') && !is_white_space(self.ch) {
                if len < 3 {
                    pre3[len] = self.ch | 0x20;
                }
                len += 1;
                self.advance();
            }
            let hit = KEYWORDS.iter().find(|(word, kind, _)| {
                word.iter().zip(pre3).all(|(&w, p)| u32::from(w) == p)
                    && (len <= 3 || *kind == MONTH_NAME)
            });
            let (kind, value) = hit.map_or((0, 0), |&(_, k, v)| (k, v));
            return Tok::Keyword {
                kind,
                value,
                len: len as i32,
            };
        }
        if is_white_space(self.ch) || is_line_terminator(self.ch) {
            self.advance();
            return Tok::WhiteSpace;
        }
        if self.ch == u32::from(b'(') {
            let mut balance = 0;
            loop {
                if self.ch == u32::from(b')') {
                    balance -= 1;
                } else if self.ch == u32::from(b'(') {
                    balance += 1;
                }
                self.advance();
                if balance <= 0 || self.ch == 0 {
                    break;
                }
            }
            return Tok::Unknown;
        }
        self.advance();
        Tok::Unknown
    }
    fn next(&mut self) -> Tok {
        let t = self.next;
        self.next = self.scan();
        t
    }
    fn peek(&self) -> Tok {
        self.next
    }
    fn skip_symbol(&mut self, c: u8) -> bool {
        if self.next == Tok::Symbol(c) {
            self.next = self.scan();
            return true;
        }
        false
    }
}

fn read_milliseconds(tok: Tok) -> i32 {
    let Tok::Number { value, len } = tok else {
        return 0;
    };
    match len {
        1 => value * 100,
        2 => value * 10,
        3 => value,
        _ => value / 10i32.pow(len.min(9) as u32 - 3),
    }
}

struct Day {
    comp: [i32; 3],
    index: usize,
    named_month: i32,
    iso: bool,
}

impl Day {
    fn add(&mut self, n: i32) -> bool {
        if self.index < 3 {
            self.comp[self.index] = n;
            self.index += 1;
            return true;
        }
        false
    }
    fn write(&mut self) -> Option<(i32, i32, i32)> {
        if self.index < 1 {
            return None;
        }
        while self.index < 3 {
            self.comp[self.index] = 1;
            self.index += 1;
        }
        let c = self.comp;
        let is_day = |x| between(x, 1, 31);
        let (mut year, month, day) = if self.named_month == NONE {
            if self.iso || !is_day(c[0]) {
                (c[0], c[1], c[2])
            } else {
                (c[2], c[0], c[1])
            }
        } else if !is_day(c[0]) {
            (c[0], self.named_month, c[1])
        } else {
            (c[1], self.named_month, c[0])
        };
        if !self.iso {
            if between(year, 0, 49) {
                year += 2000;
            } else if between(year, 50, 99) {
                year += 1900;
            }
        }
        (between(month, 1, 12) && is_day(day)).then_some((year, month - 1, day))
    }
}

struct Time {
    comp: [i32; 4],
    index: usize,
    hour_offset: i32,
}

impl Time {
    fn is_empty(&self) -> bool {
        self.index == 0
    }
    fn is_expecting(&self, n: i32) -> bool {
        (self.index == 1 && between(n, 0, 59))
            || (self.index == 2 && between(n, 0, 59))
            || (self.index == 3 && between(n, 0, 999))
    }
    fn add(&mut self, n: i32) -> bool {
        if self.index < 4 {
            self.comp[self.index] = n;
            self.index += 1;
            return true;
        }
        false
    }
    fn add_final(&mut self, n: i32) -> bool {
        if !self.add(n) {
            return false;
        }
        while self.index < 4 {
            self.comp[self.index] = 0;
            self.index += 1;
        }
        true
    }
    fn write(&mut self) -> Option<[i32; 4]> {
        while self.index < 4 {
            self.comp[self.index] = 0;
            self.index += 1;
        }
        let [mut h, m, s, ms] = self.comp;
        if self.hour_offset != NONE {
            if !between(h, 0, 12) {
                return None;
            }
            h = h % 12 + self.hour_offset;
        }
        let valid =
            between(h, 0, 23) && between(m, 0, 59) && between(s, 0, 59) && between(ms, 0, 999);
        (valid || (h == 24 && m == 0 && s == 0 && ms == 0)).then_some([h, m, s, ms])
    }
}

struct Tz {
    sign: i32,
    hour: i32,
    minute: i32,
}

impl Tz {
    fn set(&mut self, hours: i32) {
        self.sign = if hours < 0 { -1 } else { 1 };
        self.hour = hours * self.sign;
        self.minute = 0;
    }
    fn is_expecting(&self, n: i32) -> bool {
        self.hour != NONE && self.minute == NONE && between(n, 0, 59)
    }
    fn is_utc(&self) -> bool {
        self.hour == 0 && self.minute == 0
    }
    /// `Some(None)`: no offset given (local time).
    fn write(&self) -> Option<Option<i32>> {
        if self.sign == NONE {
            return Some(None);
        }
        let h = if self.hour == NONE { 0 } else { self.hour } as u32;
        let m = if self.minute == NONE { 0 } else { self.minute } as u32;
        let total = h.wrapping_mul(3600).wrapping_add(m.wrapping_mul(60));
        if total > i32::MAX as u32 {
            return None;
        }
        Some(Some(if self.sign < 0 {
            -(total as i32)
        } else {
            total as i32
        }))
    }
}

/// V8 `ParseES5DateTime`: the next token for the legacy parser, `End` when done.
fn parse_es5(sc: &mut Scanner, day: &mut Day, time: &mut Time, tz: &mut Tz) -> Tok {
    if sc.peek().is_sign() {
        let sign_tok = sc.next();
        if sc.peek().number_of_len(6).is_none() {
            return sign_tok;
        }
        let year = sc.next().number_of_len(6).unwrap_or(0);
        if sign_tok == Tok::Symbol(b'-') && year == 0 {
            return sign_tok;
        }
        day.add(if sign_tok == Tok::Symbol(b'-') {
            -year
        } else {
            year
        });
    } else if let Some(year) = sc.peek().number_of_len(4) {
        sc.next();
        day.add(year);
    } else {
        return sc.next();
    }
    if sc.skip_symbol(b'-') {
        match sc.peek().number_of_len(2) {
            Some(m) if between(m, 1, 12) => day.add(sc.next().number_of_len(2).unwrap_or(m)),
            _ => return sc.next(),
        };
        if sc.skip_symbol(b'-') {
            match sc.peek().number_of_len(2) {
                Some(d) if between(d, 1, 31) => day.add(sc.next().number_of_len(2).unwrap_or(d)),
                _ => return sc.next(),
            };
        }
    }
    if !matches!(
        sc.peek(),
        Tok::Keyword {
            kind: TIME_SEPARATOR,
            ..
        }
    ) {
        if sc.peek() != Tok::End {
            return sc.next();
        }
    } else {
        sc.next();
        let Some(h) = sc.peek().number_of_len(2).filter(|&h| between(h, 0, 24)) else {
            return Tok::Invalid;
        };
        let hour_is_24 = h == 24;
        sc.next();
        time.add(h);
        if !sc.skip_symbol(b':') {
            return Tok::Invalid;
        }
        let Some(m) = sc
            .peek()
            .number_of_len(2)
            .filter(|&m| between(m, 0, 59) && !(hour_is_24 && m > 0))
        else {
            return Tok::Invalid;
        };
        sc.next();
        time.add(m);
        if sc.skip_symbol(b':') {
            let Some(s) = sc
                .peek()
                .number_of_len(2)
                .filter(|&s| between(s, 0, 59) && !(hour_is_24 && s > 0))
            else {
                return Tok::Invalid;
            };
            sc.next();
            time.add(s);
            if sc.skip_symbol(b'.') {
                match sc.peek() {
                    Tok::Number { value, .. } if !(hour_is_24 && value > 0) => {
                        let t = sc.next();
                        time.add(read_milliseconds(t));
                    }
                    _ => return Tok::Invalid,
                }
            }
        }
        if sc.peek().is_z() {
            sc.next();
            tz.set(0);
        } else if sc.peek().is_sign() {
            tz.sign = if sc.next() == Tok::Symbol(b'+') {
                1
            } else {
                -1
            };
            if let Some(hm) = sc.peek().number_of_len(4) {
                sc.next();
                if !between(hm / 100, 0, 23) || !between(hm % 100, 0, 59) {
                    return Tok::Invalid;
                }
                tz.hour = hm / 100;
                tz.minute = hm % 100;
            } else {
                let Some(h) = sc.peek().number_of_len(2).filter(|&h| between(h, 0, 23)) else {
                    return Tok::Invalid;
                };
                sc.next();
                tz.hour = h;
                if !sc.skip_symbol(b':') {
                    return Tok::Invalid;
                }
                let Some(m) = sc.peek().number_of_len(2).filter(|&m| between(m, 0, 59)) else {
                    return Tok::Invalid;
                };
                sc.next();
                tz.minute = m;
            }
        }
        if sc.peek() != Tok::End {
            return Tok::Invalid;
        }
    }
    if tz.hour == NONE && time.is_empty() {
        tz.set(0);
    }
    day.iso = true;
    Tok::End
}

/// V8 `DateParser::Parse`: year, month (0-based), day, hour, minute, second, ms, UTC offset.
fn parse_fields(s: &str) -> Option<([i32; 7], Option<i32>)> {
    let mut sc = Scanner::new(s);
    let mut tz = Tz {
        sign: NONE,
        hour: NONE,
        minute: NONE,
    };
    let mut time = Time {
        comp: [0; 4],
        index: 0,
        hour_offset: NONE,
    };
    let mut day = Day {
        comp: [0; 3],
        index: 0,
        named_month: NONE,
        iso: false,
    };
    let mut token = parse_es5(&mut sc, &mut day, &mut time, &mut tz);
    if token == Tok::Invalid {
        return None;
    }
    let mut has_read_number = day.index > 0;
    while token != Tok::End {
        match token {
            Tok::Number { value: n, .. } => {
                has_read_number = true;
                if sc.skip_symbol(b':') {
                    if sc.skip_symbol(b':') {
                        if !time.is_empty() {
                            return None;
                        }
                        time.add(n);
                        time.add(0);
                    } else {
                        if !time.add(n) {
                            return None;
                        }
                        if sc.peek() == Tok::Symbol(b'.') {
                            sc.next();
                        }
                    }
                } else if sc.skip_symbol(b'.') && time.is_expecting(n) {
                    time.add(n);
                    if !matches!(sc.peek(), Tok::Number { .. }) {
                        return None;
                    }
                    let ms = read_milliseconds(sc.next());
                    if ms < 0 {
                        return None;
                    }
                    time.add_final(ms);
                } else if tz.is_expecting(n) {
                    tz.minute = n;
                } else if time.is_expecting(n) {
                    time.add_final(n);
                    let p = sc.peek();
                    if p != Tok::End && p != Tok::WhiteSpace && !p.is_z() && !p.is_sign() {
                        return None;
                    }
                } else {
                    if !day.add(n) {
                        return None;
                    }
                    sc.skip_symbol(b'-');
                }
            }
            Tok::Keyword { kind, value, .. } => {
                if kind == AM_PM && !time.is_empty() {
                    time.hour_offset = value;
                } else if kind == MONTH_NAME {
                    day.named_month = value;
                    sc.skip_symbol(b'-');
                } else if kind == ZONE_NAME && has_read_number {
                    tz.set(value);
                } else if has_read_number || matches!(sc.peek(), Tok::Number { .. }) {
                    return None;
                }
            }
            Tok::Symbol(c) if token.is_sign() && (tz.is_utc() || !time.is_empty()) => {
                tz.sign = if c == b'-' { -1 } else { 1 };
                let (mut n, mut len) = (0, 0);
                if let Tok::Number { value, len: l } = sc.peek() {
                    sc.next();
                    (n, len) = (value, l);
                }
                has_read_number = true;
                if sc.peek() == Tok::Symbol(b':') {
                    tz.hour = n;
                    tz.minute = NONE;
                } else if len == 1 || len == 2 {
                    tz.hour = n;
                    tz.minute = 0;
                } else if len == 3 || len == 4 {
                    tz.hour = n / 100;
                    tz.minute = n % 100;
                } else {
                    return None;
                }
            }
            Tok::Symbol(b'+' | b'-' | b')') if has_read_number => return None,
            _ => {}
        }
        token = sc.next();
    }
    let (y, mo, d) = day.write()?;
    let [h, mi, s, ms] = time.write()?;
    let offset = tz.write()?;
    Some(([y, mo, d, h, mi, s, ms], offset))
}

/// `new Date(string).getTime()` (V8 `ParseDateTimeString`).
fn parse_date(s: &str) -> Result<f64, String> {
    let Some((f, offset)) = parse_fields(s) else {
        return Ok(f64::NAN);
    };
    let [y, mo, d, h, mi, sec, ms] = f.map(f64::from);
    let date = make_date(make_day(y, mo, d), make_time(h, mi, sec, ms));
    if date.is_nan() {
        return Ok(f64::NAN);
    }
    let date = match offset {
        None => {
            if date.abs() > MAX_TIME_BEFORE_UTC {
                return Ok(f64::NAN);
            }
            let local = date as i64;
            (local - machine_zone().offset_from_local(local.div_euclid(1000))? * 1000) as f64
        }
        Some(off) => {
            let utc = date - f64::from(off) * 1000.0;
            if utc.abs() > MAX_TIME {
                return Ok(f64::NAN);
            }
            utc
        }
    };
    Ok(time_clip(date))
}

// ---------- ToNumber for the `now` argument ----------

fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| is_white_space(u32::from(c)) || is_line_terminator(u32::from(c)))
}

/// ECMAScript `StringToNumber`.
fn string_to_number(s: &str) -> f64 {
    let s = js_trim(s);
    if s.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(digits) = s.strip_prefix(prefix) {
            if digits.is_empty() || !digits.chars().all(|c| c.is_digit(radix)) {
                return f64::NAN;
            }
            return digits.chars().fold(0.0, |acc, c| {
                acc * f64::from(radix) + f64::from(c.to_digit(radix).unwrap_or(0))
            });
        }
    }
    let unsigned = s.strip_prefix(['+', '-']).unwrap_or(s);
    if unsigned == "Infinity" {
        return if s.starts_with('-') {
            f64::NEG_INFINITY
        } else {
            f64::INFINITY
        };
    }
    let (mantissa, exponent) = match unsigned.find(['e', 'E']) {
        Some(i) => (&unsigned[..i], Some(&unsigned[i + 1..])),
        None => (unsigned, None),
    };
    let (int, frac) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = |p: &str| p.bytes().all(|b| b.is_ascii_digit());
    let exp_ok = exponent.is_none_or(|e| {
        let e = e.strip_prefix(['+', '-']).unwrap_or(e);
        !e.is_empty() && digits(e)
    });
    if int.len() + frac.len() == 0 || !digits(int) || !digits(frac) || !exp_ok {
        return f64::NAN;
    }
    s.parse().unwrap_or(f64::NAN)
}

/// ToNumber of an array: its `join(",")`, then StringToNumber. Two or more items join with a
/// comma, which no number holds.
fn array_to_number(items: &[Value]) -> f64 {
    match items {
        [] => 0.0,
        [item] => match item {
            Value::Null => 0.0,
            Value::String(s) => string_to_number(s),
            Value::Array(inner) => array_to_number(inner),
            Value::Object(o) if o.contains_key("$undefined") => 0.0,
            // A BigInt's String is its decimal digits.
            Value::Object(o) if o.contains_key("$bigint") => o
                .get("$bigint")
                .and_then(Value::as_str)
                .map_or(f64::NAN, string_to_number),
            // String(-0) is "0"; NaN and the infinities read back as themselves.
            _ => crate::js::as_number(item).map_or(f64::NAN, |n| n + 0.0),
        },
        _ => f64::NAN,
    }
}

/// The time value `formatToParts(now)` reads: `Date.now()` when `now` is undefined (the
/// default parameter), else ToNumber(now).
fn now_value(now: &Value) -> Result<f64, String> {
    if crate::js::is_undefined(now) {
        return Ok(current_ms());
    }
    Ok(match now {
        Value::Null => 0.0,
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::String(s) => string_to_number(s),
        Value::Array(items) => array_to_number(items),
        Value::Object(o) if o.contains_key("$bigint") => {
            return Err("TypeError: Cannot convert a BigInt value to a number".into());
        }
        Value::Object(o) if o.contains_key("$date") => match o.get("$date") {
            Some(Value::String(s)) if s != "Invalid" => parse_date(s)?,
            _ => f64::NAN,
        },
        // Numbers, plain or marked (`-0`, NaN, the infinities); any other object is NaN.
        _ => crate::js::as_number(now).unwrap_or(f64::NAN),
    })
}

fn current_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or_else(
            |e| -(e.duration().as_millis() as f64),
            |d| d.as_millis() as f64,
        )
}

// ---------- the four exports ----------

/// `Math.floor(instantMs / 1000) * 1000` subtracted from the zone's wall clock read as UTC.
fn tz_offset_ms(instant: f64, zone: &Zone) -> Result<f64, String> {
    let [y, mo, d, h, mi, s] = fields(zone, clipped(instant)?)?;
    Ok(date_utc(y, mo - 1.0, d, h, mi, s) - (instant / 1000.0).floor() * 1000.0)
}

fn start_of_zoned_day(year: f64, month: f64, day: f64, zone: &Zone) -> Result<f64, String> {
    let wall = date_utc(year, month - 1.0, day, 0.0, 0.0, 0.0);
    let first = wall - tz_offset_ms(wall, zone)?;
    Ok(wall - tz_offset_ms(first, zone)?)
}

/// Port of `zonedLocalToUtc` (`packages/types/src/time.ts:16`).
pub fn zoned_local_to_utc(local_date_time_str: String, timezone: String) -> Result<Value, String> {
    let date = parse_date(&local_date_time_str)?;
    if date.is_nan() {
        return date_value(date);
    }
    let zone = zone(&timezone)?;
    let [y, mo, d, h, mi, s] = fields(&zone, date)?;
    let formatted = format!("{y}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}");
    let diff = parse_date(&local_date_time_str)? - parse_date(&formatted)?;
    date_value(time_clip(date + diff))
}

/// Port of `isValidIanaTimezone` (`packages/types/src/time.ts:47`).
pub fn is_valid_iana_timezone(timezone: String) -> Result<bool, String> {
    Ok(resolve(&timezone).is_some())
}

/// Port of `zonedDayRange` (`packages/types/src/time.ts:79`).
pub fn zoned_day_range(tz: String, now: Value) -> Result<Value, String> {
    let zone = zone(&tz)?;
    let [year, month, day, ..] = fields(&zone, clipped(now_value(&now)?)?)?;
    let start = start_of_zoned_day(year, month, day, &zone)?;
    let next = date_utc(year, month - 1.0, day + 1.0, 0.0, 0.0, 0.0);
    let (ny, nm, nd) = if next.is_nan() {
        (f64::NAN, f64::NAN, f64::NAN)
    } else {
        let (y, m, d) = civil_from_days((next / MS_PER_DAY).floor() as i64);
        (y as f64, m as f64, d as f64)
    };
    let end = start_of_zoned_day(ny, nm, nd, &zone)?;
    Ok(json!({ "from": iso(start)?, "to": iso(end)? }))
}

/// Port of `zonedYmd` (`packages/types/src/time.ts:96`).
pub fn zoned_ymd(iso: String, tz: String) -> Result<String, String> {
    let zone = zone(&tz)?;
    let [y, m, d, ..] = fields(&zone, clipped(parse_date(&iso)?)?)?;
    Ok(format!("{y}-{m:02}-{d:02}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(s: &str) -> String {
        let t = parse_date(s).unwrap();
        if t.is_nan() {
            "NaN".into()
        } else {
            iso(t).unwrap()
        }
    }

    #[test]
    fn parses_like_v8_with_explicit_offsets() {
        assert_eq!(utc("2026-12-21T00:00Z"), "2026-12-21T00:00:00.000Z");
        assert_eq!(utc("2026-12-21"), "2026-12-21T00:00:00.000Z");
        assert_eq!(utc("+002026-01-01"), "2026-01-01T00:00:00.000Z");
        assert_eq!(utc("1970-01-01T00:00:00+0530"), "1969-12-31T18:30:00.000Z");
        assert_eq!(
            utc("Thu, 01 Jan 1970 00:00:00 GMT+0130"),
            "1969-12-31T22:30:00.000Z"
        );
        assert_eq!(
            utc("Jan 1 2000 12:00:00.1234567890 z"),
            "2000-01-01T12:00:00.123Z"
        );
        assert_eq!(
            utc("2000-01-01 00:00 +1193047:"),
            "1999-12-31T23:28:16.000Z"
        );
        assert_eq!(utc("2000-01-01 00:00 +596524:"), "NaN");
        assert_eq!(utc("T"), "NaN");
        assert_eq!(utc("12:00"), "NaN");
        assert_eq!(utc("Jan 1 2000 13:00 pm"), "NaN");
        assert_eq!(utc("1 jan 1000000"), "NaN");
    }

    #[test]
    fn zone_names_follow_icu() {
        for ok in [
            "utc",
            "AMERICA/NEW_YORK",
            "+05",
            "+0500",
            "-03:30",
            "\u{2212}05:00",
            "PST",
            "SystemV/AST4ADT",
        ] {
            assert!(resolve(ok).is_some(), "{ok}");
        }
        for bad in [
            "",
            "Z",
            "+05:00:00",
            "+24:00",
            "Factory",
            "Etc/Unknown",
            " UTC",
            "GMT+5",
            "Mars/Base",
        ] {
            assert!(resolve(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn ymd_uses_era_year_and_fails_like_intl() {
        assert_eq!(
            zoned_ymd("-000005-01-01T00:00:00Z".into(), "UTC".into()).unwrap(),
            "6-01-01"
        );
        assert_eq!(
            zoned_ymd("+275760-09-13T00:00:00Z".into(), "UTC".into()).unwrap(),
            "275760-09-13"
        );
        assert_eq!(
            zoned_ymd("x".into(), "UTC".into()).unwrap_err(),
            INVALID_TIME
        );
        assert_eq!(
            zoned_ymd("x".into(), "Nope".into()).unwrap_err(),
            "RangeError: Invalid time zone specified: Nope"
        );
    }

    #[test]
    fn day_range_follows_dst() {
        let r = zoned_day_range(
            "America/New_York".into(),
            json!({"$date": "2026-03-08T07:00:00.000Z"}),
        )
        .unwrap();
        assert_eq!(
            r,
            json!({"from": "2026-03-08T05:00:00.000Z", "to": "2026-03-09T04:00:00.000Z"})
        );
        let e = zoned_day_range("UTC".into(), json!({"$date": "Invalid"})).unwrap_err();
        assert_eq!(e, INVALID_TIME);
    }

    #[test]
    fn now_converts_like_to_number() {
        let epoch = json!({"from": "1970-01-01T00:00:00.000Z", "to": "1970-01-02T00:00:00.000Z"});
        for now in [
            json!(null),
            json!({"$num": "-0"}),
            json!([{"$num": "-0"}]),
            json!([{"$bigint": "5"}]),
            json!([[{"$bigint": "5"}]]),
        ] {
            assert_eq!(
                zoned_day_range("UTC".into(), now.clone()).unwrap(),
                epoch,
                "{now}"
            );
        }
        let e = zoned_day_range("UTC".into(), json!({"$bigint": "0"})).unwrap_err();
        assert_eq!(e, "TypeError: Cannot convert a BigInt value to a number");
    }

    #[test]
    fn far_instants_use_shifted_rules() {
        let z = resolve("America/New_York").unwrap();
        assert_eq!(
            z.offset_at(1_593_561_600 + 1000 * CYCLE).unwrap(),
            -4 * 3600
        );
        assert_eq!(
            z.offset_at(-1000 * CYCLE).unwrap(),
            -(4 * 3600 + 56 * 60 + 2)
        );
    }
}
