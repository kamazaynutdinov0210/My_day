//! The Rust port of `workers/reminders/src/index.ts`, reached through the bridge shim
//! `workers/reminders/src/index.bridge.ts`.
//!
//! The worker's logic (`processDueReminders`, `sendPushToUser`, `MailService.sendReminderEmail`
//! and the push allowlist) is written once, generic over [`Effects`]: the database, SMTP, Web
//! Push, `process.env` and the console. The bridge exports run it on [`Mem`], an in-memory
//! store that logs every call exactly as the shim's fakes do, so `diff` proves the call
//! sequence and arguments; `rust/app/src/units/reminders.rs` runs it on SQLite (ADR-012/013).
//!
//! Engine pieces ported so results match Node: WHATWG URL (`url` crate) for the allowlist and
//! the VAPID subject, ECMAScript `Number(string)` for `SMTP_PORT`, `String.prototype.slice`
//! (UTF-16 units) for `lastError`, `JSON.stringify` for the push payload, and ICU's
//! `toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone })` with ICU's
//! zone names (taken from `rust/time-rs`, see `rust/research/timezones.md`).

#![forbid(unsafe_code)]

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use jiff::Timestamp;
use jiff::tz::{Offset, TimeZone};
use serde_json::{Map, Value, json};
use url::Url;

use super::js;
use super::utf16;

const BATCH_SIZE: i64 = 100;
const MAX_RETRIES: i64 = 3;
const STALE_AFTER_MS: i64 = 10 * 60_000;
const DEFAULT_TIMEZONE: &str = "Asia/Tashkent";
const DEFAULT_FROM: &str = "noreply@myday.local";
const INVALID: &str = "TypeError: invalid scenario";
const TIME_MAX: i64 = 4_102_444_800_000; // the shim's scenario range: 1970..2100
const JS_INFINITY: &str = "Infinity"; // recorded-literal: ECMAScript StringToNumber's case-sensitive keyword
const INVALID_ZONE: &str = "Invalid time zone specified: "; // recorded-literal: V8 Intl's RangeError text
const ENV_KEYS: [&str; 8] = [
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "EMAIL_FROM",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
];

// ---------- push endpoint allowlist (security parity gate 3) ----------

/// `isAllowedPushEndpoint`: HTTPS only, no credentials, default port, allowlisted push
/// services, never private/loopback/link-local/metadata hosts.
pub(crate) fn allowed_push_endpoint(value: &str) -> bool {
    if value.is_empty() {
        return false;
    }
    let Ok(url) = Url::parse(value) else {
        return false;
    };
    // `url.port` is '' for the scheme's default port, as `Url::port` is `None`.
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some_and(|p| !p.is_empty())
        || url.port().is_some()
    {
        return false;
    }
    let lower = url.host_str().unwrap_or("").to_lowercase();
    let host = lower.strip_suffix('.').unwrap_or(&lower);
    if blocked_host(host) {
        return false;
    }
    host == "fcm.googleapis.com"
        || [
            "push.services.mozilla.com",
            "notify.windows.com",
            "push.apple.com",
        ]
        .iter()
        .any(|suffix| {
            host == *suffix || host.strip_suffix(suffix).is_some_and(|h| h.ends_with('.'))
        })
}

/// The text between `prefix` and the next `.`, if `host` starts with `prefix` and has that dot.
fn octet_after<'a>(host: &'a str, prefix: &str) -> Option<&'a str> {
    let (octet, _) = host.strip_prefix(prefix)?.split_once('.')?;
    octet.bytes().all(|b| b.is_ascii_digit()).then_some(octet)
}

fn blocked_host(host: &str) -> bool {
    let in_range = |octet: Option<&str>, len: usize, lo: u32, hi: u32| {
        octet.is_some_and(|o| {
            o.len() == len && o.parse::<u32>().is_ok_and(|n| (lo..=hi).contains(&n))
        })
    };
    let cgnat = octet_after(host, "100.");
    let private172 = octet_after(host, "172.");
    host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || ["0.", "10.", "127.", "169.254.", "192.168."].iter().any(|p| host.starts_with(p))
        // /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
        || in_range(cgnat, 2, 64, 99)
        || in_range(cgnat, 3, 100, 127)
        // /^172\.(1[6-9]|2\d|3[01])\./
        || in_range(private172, 2, 16, 31)
        || host == "::1"
        || (host.contains(':')
            && ["fe8", "fe9", "fea", "feb", "fc", "fd", "ff"].iter().any(|p| host.starts_with(p)))
}

// ---------- the worker, generic over its effects ----------

/// A thrown JS error: its class name and message.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct JsError {
    pub name: &'static str,
    pub message: String,
}

impl JsError {
    pub(crate) fn error(message: impl Into<String>) -> Self {
        Self {
            name: "Error",
            message: message.into(),
        }
    }
    fn to_value(&self) -> Value {
        json!({ "name": self.name, "message": self.message })
    }
}

/// A claimed reminder with its user, as `findMany({ include: { user } })` returns it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Claimed {
    pub id: String,
    pub user_id: String,
    pub title: String,
    pub remind_at: i64,
    pub channel: String,
    pub retry_count: i64,
    pub email: String,
    pub timezone: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Subscription {
    pub id: String,
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

/// The failure update of a reminder: `FAILED` at the last attempt, else `SCHEDULED` again.
/// `last_error` is a JS string (`message.slice(0, 500)` can cut a surrogate pair).
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Retry {
    Failed {
        retry_count: i64,
        last_error: Value,
    },
    Scheduled {
        retry_count: i64,
        remind_at: i64,
        last_error: Value,
    },
}

/// What `getTransporter` builds: nodemailer's options plus the sender.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Smtp {
    pub host: String,
    pub port: f64,
    pub secure: bool,
    pub auth: Option<(String, String)>,
    pub from: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Mail {
    pub from: String,
    pub to: String,
    pub subject: String,
    pub text: String,
    pub html: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Vapid {
    pub subject: String,
    pub public_key: String,
    pub private_key: String,
}

/// Everything the worker does outside its own logic. `scoped` gives the handle one reminder's
/// delivery runs with (the in-memory store logs under that reminder's id).
pub(crate) trait Effects: Sized {
    fn scoped(&self, reminder_id: &str) -> Self;
    fn env(&self, key: &str) -> Option<String>;
    /// `console.log` / `console.error` / `console.warn` (`level` is the method name).
    fn console(&self, level: &str, args: Vec<Value>);
    /// Nest `Logger.log(message)` of the logger named `context`.
    fn logger(&self, context: &str, message: &str);
    /// `reminder.updateMany`: `PROCESSING` rows with `updatedAt < cutoff` back to `SCHEDULED`.
    async fn recover_stale(&self, cutoff: i64) -> Result<(), String>;
    /// `reminder.findMany`: ids of `SCHEDULED` rows with `remindAt <= now`, oldest first.
    async fn due(&self, now: i64, take: i64) -> Result<Vec<String>, String>;
    /// `reminder.updateMany` where id and `SCHEDULED`: `PROCESSING`, `updatedAt = now`.
    async fn claim(&self, id: &str, now: i64) -> Result<bool, String>;
    /// `reminder.findMany` where id in `ids`, with the user.
    async fn claimed(&self, ids: &[String]) -> Result<Vec<Claimed>, String>;
    /// `$transaction([notification.create, reminder.update SENT])`.
    async fn deliver(&self, reminder: &Claimed, now: i64) -> Result<(), String>;
    /// `reminder.update` after a failed delivery.
    async fn retry(&self, id: &str, retry: &Retry) -> Result<(), String>;
    /// `pushSubscription.findMany` of the user.
    async fn subscriptions(&self, user_id: &str) -> Result<Vec<Subscription>, String>;
    /// `pushSubscription.delete(...).catch(() => undefined)`.
    async fn delete_subscription(&self, id: &str);
    /// `nodemailer.createTransport(options)`.
    fn transport(&self, smtp: &Smtp);
    /// `transporter.sendMail(message)`; `Err` is the thrown error's message.
    async fn send_mail(&self, smtp: &Smtp, mail: &Mail) -> Result<(), String>;
    /// `webpush.setVapidDetails(subject, publicKey, privateKey)`: `Err` is the message it throws
    /// for a bad subject or key.
    fn vapid_details(&self, vapid: &Vapid) -> Result<(), String>;
    /// `webpush.sendNotification`; `Err` carries the error's `statusCode`, if it had one.
    async fn send_push(
        &self,
        vapid: &Vapid,
        sub: &Subscription,
        payload: &str,
    ) -> Result<(), Option<u16>>;
}

/// `processDueReminders(prisma, mailService, now, batchSize)` on the SQLite branch.
pub(crate) async fn process_due<E: Effects>(
    fx: &E,
    now: i64,
    batch_size: i64,
) -> Result<i64, String> {
    fx.recover_stale(now - STALE_AFTER_MS).await?;
    let due = fx.due(now, batch_size).await?;
    let mut claimed = Vec::new();
    for id in due {
        if fx.claim(&id, now).await? {
            claimed.push(id);
        }
    }
    if claimed.is_empty() {
        return Ok(0);
    }
    let reminders = fx.claimed(&claimed).await?;
    // Promise.all: every delivery runs to its end; the call rejects with the first failure.
    let outcomes = futures::future::join_all(
        reminders
            .iter()
            .map(|r| deliver_one(fx.scoped(&r.id), r, now)),
    )
    .await;
    let mut delivered = 0;
    for outcome in outcomes {
        if outcome? {
            delivered += 1;
        }
    }
    Ok(delivered)
}

/// One reminder's `Promise.all` callback: `Ok(true)` when delivered, `Ok(false)` when it was
/// rescheduled or failed, `Err` when that failure update itself failed.
async fn deliver_one<E: Effects>(fx: E, r: &Claimed, now: i64) -> Result<bool, String> {
    let timezone = if r.timezone.is_empty() {
        DEFAULT_TIMEZONE
    } else {
        &r.timezone
    };
    match try_deliver(&fx, r, timezone, now).await {
        Ok(()) => {
            fx.console(
                "log",
                vec![format!("[reminders-worker] Delivered reminder {}", r.id).into()],
            );
            Ok(true)
        }
        Err(message) => {
            let next = r.retry_count + 1;
            fx.console(
                "error",
                vec![
                    format!(
                        "[reminders-worker] Failed to deliver reminder {} (attempt {next})",
                        r.id
                    )
                    .into(),
                ],
            );
            let units = utf16::units(&message);
            let last_error = js::utf16_string(utf16::slice_units(&units, 0, units.len().min(500)));
            let retry = if next >= MAX_RETRIES {
                Retry::Failed {
                    retry_count: next,
                    last_error,
                }
            } else {
                Retry::Scheduled {
                    retry_count: next,
                    remind_at: now + next * 60_000,
                    last_error,
                }
            };
            fx.retry(&r.id, &retry).await?;
            Ok(false)
        }
    }
}

async fn try_deliver<E: Effects>(
    fx: &E,
    r: &Claimed,
    timezone: &str,
    now: i64,
) -> Result<(), String> {
    if r.channel == "TELEGRAM" {
        return Err("Telegram channel is not supported".into());
    }
    if r.channel == "EMAIL" && !r.email.is_empty() {
        send_reminder_email(fx, &r.email, &r.title, r.remind_at, timezone)
            .await
            .map_err(|e| e.message)?;
    }
    fx.deliver(r, now).await?;
    if r.channel == "BROWSER" {
        let body = format!("Reminder: {}", r.title);
        if let Err(e) = send_push_to_user(fx, &r.user_id, &r.title, &body, "/today").await {
            fx.console(
                "error",
                vec![
                    format!(
                        "[reminders-worker] Push fan-out failed for reminder {}",
                        r.id
                    )
                    .into(),
                    e.message.into(),
                ],
            );
        }
    }
    Ok(())
}

fn non_empty(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.is_empty())
}

/// `sendPushToUser(prisma, userId, { title, body, url })`: the number of pushes sent.
pub(crate) async fn send_push_to_user<E: Effects>(
    fx: &E,
    user_id: &str,
    title: &str,
    body: &str,
    url: &str,
) -> Result<i64, JsError> {
    let (Some(public_key), Some(private_key)) = (
        non_empty(fx.env("VAPID_PUBLIC_KEY")),
        non_empty(fx.env("VAPID_PRIVATE_KEY")),
    ) else {
        return Ok(0);
    };
    let subscriptions = fx.subscriptions(user_id).await.map_err(JsError::error)?;
    if subscriptions.is_empty() {
        return Ok(0);
    }
    let mut deliverable = Vec::new();
    for sub in subscriptions {
        if allowed_push_endpoint(&sub.endpoint) {
            deliverable.push(sub);
        } else {
            fx.console(
                "error",
                vec![
                    format!(
                        "[reminders-worker] Skipped disallowed push endpoint for subscription {}",
                        sub.id
                    )
                    .into(),
                ],
            );
            fx.delete_subscription(&sub.id).await;
        }
    }
    if deliverable.is_empty() {
        return Ok(0);
    }
    let from = fx.env("EMAIL_FROM").unwrap_or_else(|| DEFAULT_FROM.into());
    let subject = non_empty(fx.env("VAPID_SUBJECT")).unwrap_or_else(|| {
        if from.starts_with("mailto:") || from.starts_with("http") {
            from
        } else {
            format!("mailto:{from}")
        }
    });
    let vapid = Vapid {
        subject,
        public_key,
        private_key,
    };
    fx.vapid_details(&vapid).map_err(JsError::error)?;
    // JSON.stringify(payload): serde_json escapes exactly the characters JSON.stringify does.
    let payload = json!({ "title": title, "body": body, "url": url }).to_string();
    let mut sent = 0;
    for sub in &deliverable {
        match fx.send_push(&vapid, sub, &payload).await {
            Ok(()) => sent += 1,
            Err(Some(404 | 410)) => {
                fx.delete_subscription(&sub.id).await;
                fx.console(
                    "log",
                    vec![
                        format!(
                            "[reminders-worker] Pruned dead push subscription {}",
                            sub.id
                        )
                        .into(),
                    ],
                );
            }
            Err(status) => {
                let status = status.map_or_else(|| "unknown".to_string(), |s| s.to_string());
                fx.console(
                    "error",
                    vec![format!("[reminders-worker] Push send failed for subscription {} (status {status})", sub.id).into()],
                );
            }
        }
    }
    Ok(sent)
}

/// `MailService.getTransporter`: `None` without `SMTP_HOST`.
fn transporter<E: Effects>(fx: &E) -> Option<Smtp> {
    let host = non_empty(fx.env("SMTP_HOST"))?;
    let port = fx.env("SMTP_PORT").map_or(587.0, |p| string_to_number(&p));
    let auth = non_empty(fx.env("SMTP_USER")).zip(non_empty(fx.env("SMTP_PASSWORD")));
    let from = fx.env("EMAIL_FROM").unwrap_or_else(|| DEFAULT_FROM.into());
    Some(Smtp {
        host,
        port,
        secure: port == 465.0,
        auth,
        from,
    })
}

/// `MailService.sendReminderEmail(email, title, remindAt, userTimezone)`. The title goes into
/// the HTML unescaped, as in the original.
pub(crate) async fn send_reminder_email<E: Effects>(
    fx: &E,
    email: &str,
    title: &str,
    remind_at: i64,
    timezone: &str,
) -> Result<(), JsError> {
    let Some(smtp) = transporter(fx) else {
        fx.logger(
            "MailService",
            "[MAIL DEV] Reminder email skipped (SMTP not configured)",
        );
        return Ok(());
    };
    fx.transport(&smtp);
    let when = format_reminder_time(remind_at, timezone)?;
    let mail = Mail {
        from: smtp.from.clone(),
        to: email.to_string(),
        subject: format!("Reminder: {title}"),
        text: format!("Reminder: {title}\nScheduled for: {when} ({timezone})"),
        html: format!(
            "<p>Reminder: <strong>{title}</strong></p><p>Scheduled for: {when} ({timezone})</p>"
        ),
    };
    fx.send_mail(&smtp, &mail).await.map_err(JsError::error)
}

// ---------- ECMAScript Number(string) ----------

fn is_js_space(c: char) -> bool {
    matches!(
        u32::from(c),
        0x09 | 0x0A | 0x0B | 0x0C | 0x0D | 0x20 | 0xA0 | 0x1680 | 0x2000
            ..=0x200A | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000 | 0xFEFF
    )
}

/// ECMAScript `StringToNumber` (what `Number(process.env.SMTP_PORT)` does).
pub(crate) fn string_to_number(s: &str) -> f64 {
    let s = s.trim_matches(is_js_space);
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
    if unsigned == JS_INFINITY {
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

// ---------- toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone }) ----------

/// ICU-only zone IDs and a tzdb zone with the same offsets (copied from `rust/time-rs`).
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
    ("ist", "Asia/Kolkata"),
    ("jst", "Japan"),
    ("mit", "Pacific/Apia"),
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

/// ICU's SystemV zones; those with a DST name follow the US rule of 1967 from 1902 on (every
/// instant here is after 1970).
const SYSV: &[&str] = &[
    "ast4", "ast4adt", "cst6", "cst6cdt", "est5", "est5edt", "hst10", "mst7", "mst7mdt", "pst8",
    "pst8pdt", "yst9", "yst9ydt",
];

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

/// The zone ICU builds for `timeZone: name`, or `None` where it throws.
fn resolve_zone(name: &str) -> Option<TimeZone> {
    if let Some(secs) = offset_id(name) {
        return Some(TimeZone::fixed(Offset::from_seconds(secs).ok()?));
    }
    if !name.is_ascii() {
        return None;
    }
    let lower = name.to_ascii_lowercase();
    if lower == "factory" || lower == "etc/unknown" {
        return None;
    }
    if let Some((_, target)) = ICU_EXTRA.iter().find(|(id, _)| *id == lower) {
        return TimeZone::get(target).ok();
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
        if id.ends_with(|c: char| c.is_ascii_digit()) {
            return Some(TimeZone::fixed(Offset::from_seconds(-hours * 3600).ok()?));
        }
        return TimeZone::posix(&format!("{},M4.5.0,M10.5.0", id.to_ascii_uppercase())).ok();
    }
    TimeZone::get(name).ok()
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

/// `new Date(ms).toLocaleString('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' })`,
/// e.g. `Dec 22, 2026, 11:04 PM`.
pub(crate) fn format_reminder_time(ms: i64, timezone: &str) -> Result<String, JsError> {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let zone = resolve_zone(timezone).ok_or_else(|| JsError {
        name: "RangeError",
        message: format!("{INVALID_ZONE}{timezone}"),
    })?;
    let instant = Timestamp::from_second(ms.div_euclid(1000)).map_err(|_| JsError {
        name: "RangeError",
        message: "Invalid time value".into(),
    })?;
    let local = ms + i64::from(zone.to_offset(instant).seconds()) * 1000;
    let (year, month, day) = civil_from_days(local.div_euclid(86_400_000));
    let minutes = local.rem_euclid(86_400_000) / 60_000;
    let (hour, minute) = (minutes / 60, minutes % 60);
    let hour12 = if hour % 12 == 0 { 12 } else { hour % 12 };
    let year = if year <= 0 { 1 - year } else { year };
    let month = MONTHS[usize::try_from(month - 1).unwrap_or(0)];
    let half = if hour < 12 { "AM" } else { "PM" };
    Ok(format!(
        "{month} {day}, {year}, {hour12}:{minute:02} {half}"
    ))
}

// ---------- in-memory effects: the shim's fakes ----------

#[derive(Clone, Debug)]
enum Stamp {
    At(i64),
    /// Prisma's `@updatedAt`: the real clock at the update.
    Now,
}

impl Stamp {
    fn before(&self, cutoff: i64) -> bool {
        matches!(self, Stamp::At(t) if *t < cutoff)
    }
    fn to_value(&self) -> Value {
        match self {
            Stamp::At(t) => (*t).into(),
            Stamp::Now => "now()".into(),
        }
    }
}

#[derive(Clone, Debug)]
struct Row {
    id: String,
    user_id: String,
    title: String,
    remind_at: i64,
    channel: String,
    status: String,
    retry_count: i64,
    updated_at: Stamp,
    last_error: Value,
    sent_at: Option<i64>,
}

impl Row {
    fn to_value(&self) -> Value {
        json!({
            "id": self.id,
            "userId": self.user_id,
            "title": self.title,
            "remindAt": self.remind_at,
            "channel": self.channel,
            "status": self.status,
            "retryCount": self.retry_count,
            "updatedAt": self.updated_at.to_value(),
            "lastError": self.last_error,
            "sentAt": self.sent_at,
        })
    }
}

#[derive(Clone, Debug)]
struct User {
    id: String,
    email: String,
    timezone: String,
}

#[derive(Clone, Debug)]
struct SubRow {
    id: String,
    user_id: String,
    endpoint: String,
    p256dh: String,
    auth: String,
}

impl SubRow {
    fn to_value(&self) -> Value {
        json!({ "id": self.id, "userId": self.user_id, "endpoint": self.endpoint, "p256dh": self.p256dh, "auth": self.auth })
    }
}

#[derive(Default)]
struct Faults {
    claim_lost: HashSet<String>,
    vanish: HashSet<String>,
    mail: HashMap<String, String>,
    transaction: HashMap<String, String>,
    push: HashMap<String, Option<u16>>,
}

#[derive(Default)]
struct State {
    env: HashMap<String, String>,
    users: Vec<User>,
    reminders: Vec<Row>,
    subs: Vec<SubRow>,
    notifications: Vec<Value>,
    faults: Faults,
    calls: Vec<Value>,
    groups: HashMap<String, Vec<Value>>,
}

/// The shim's fakes: an in-memory database, mailer and push service that log every call.
#[derive(Clone)]
struct Mem {
    state: Rc<RefCell<State>>,
    group: Option<String>,
}

impl Mem {
    fn new(state: State) -> Self {
        Self {
            state: Rc::new(RefCell::new(state)),
            group: None,
        }
    }
    fn log(&self, entry: Value) {
        let mut state = self.state.borrow_mut();
        match &self.group {
            None => state.calls.push(entry),
            Some(id) => state.groups.entry(id.clone()).or_default().push(entry),
        }
    }
    fn update(&self, id: &str, apply: impl FnOnce(&mut Row)) -> bool {
        let mut state = self.state.borrow_mut();
        let Some(row) = state.reminders.iter_mut().find(|r| r.id == id) else {
            return false;
        };
        apply(row);
        row.updated_at = Stamp::Now;
        true
    }
}

impl Effects for Mem {
    fn scoped(&self, reminder_id: &str) -> Self {
        Self {
            state: Rc::clone(&self.state),
            group: Some(reminder_id.to_string()),
        }
    }

    fn env(&self, key: &str) -> Option<String> {
        self.state.borrow().env.get(key).cloned()
    }

    fn console(&self, level: &str, args: Vec<Value>) {
        self.log(json!({ "op": format!("console.{level}"), "args": args }));
    }

    fn logger(&self, context: &str, message: &str) {
        self.log(json!({ "op": "logger.log", "message": message, "params": [context] }));
    }

    async fn recover_stale(&self, cutoff: i64) -> Result<(), String> {
        let mut count = 0;
        for row in &mut self.state.borrow_mut().reminders {
            if row.status == "PROCESSING" && row.updated_at.before(cutoff) {
                row.status = "SCHEDULED".into();
                row.updated_at = Stamp::Now;
                count += 1;
            }
        }
        self.log(json!({
            "op": "reminder.updateMany",
            "args": { "where": { "status": "PROCESSING", "updatedAt": { "lt": cutoff } }, "data": { "status": "SCHEDULED" } },
            "count": count,
        }));
        Ok(())
    }

    async fn due(&self, now: i64, take: i64) -> Result<Vec<String>, String> {
        let mut rows: Vec<(i64, String)> = self
            .state
            .borrow()
            .reminders
            .iter()
            .filter(|r| r.status == "SCHEDULED" && r.remind_at <= now)
            .map(|r| (r.remind_at, r.id.clone()))
            .collect();
        rows.sort_by_key(|(at, _)| *at); // stable: ties keep table order
        let ids: Vec<String> = rows
            .into_iter()
            .take(usize::try_from(take).unwrap_or(0))
            .map(|(_, id)| id)
            .collect();
        self.log(json!({
            "op": "reminder.findMany",
            "args": {
                "where": { "status": "SCHEDULED", "remindAt": { "lte": now } },
                "orderBy": { "remindAt": "asc" },
                "take": take,
                "select": { "id": true },
            },
            "ids": ids,
        }));
        Ok(ids)
    }

    async fn claim(&self, id: &str, now: i64) -> Result<bool, String> {
        let mut count = 0;
        {
            let mut state = self.state.borrow_mut();
            let lost = state.faults.claim_lost.contains(id);
            if let Some(row) = state.reminders.iter_mut().find(|r| r.id == id) {
                if lost {
                    // Another worker claimed the row after the due query.
                    row.status = "PROCESSING".into();
                    row.updated_at = Stamp::Now;
                }
                if row.status == "SCHEDULED" {
                    row.status = "PROCESSING".into();
                    row.updated_at = Stamp::At(now);
                    count = 1;
                }
            }
        }
        self.log(json!({
            "op": "reminder.updateMany",
            "args": { "where": { "id": id, "status": "SCHEDULED" }, "data": { "status": "PROCESSING", "updatedAt": now } },
            "count": count,
        }));
        Ok(count == 1)
    }

    async fn claimed(&self, ids: &[String]) -> Result<Vec<Claimed>, String> {
        let found: Vec<Claimed> = {
            let state = self.state.borrow();
            state
                .reminders
                .iter()
                .filter(|r| ids.contains(&r.id))
                .filter_map(|r| {
                    let user = state.users.iter().find(|u| u.id == r.user_id)?;
                    Some(Claimed {
                        id: r.id.clone(),
                        user_id: r.user_id.clone(),
                        title: r.title.clone(),
                        remind_at: r.remind_at,
                        channel: r.channel.clone(),
                        retry_count: r.retry_count,
                        email: user.email.clone(),
                        timezone: user.timezone.clone(),
                    })
                })
                .collect()
        };
        self.log(json!({
            "op": "reminder.findMany",
            "args": {
                "where": { "id": { "in": ids } },
                "include": {
                    "user": { "select": { "id": true, "email": true, "timezone": true } },
                    "task": { "select": { "id": true, "title": true } },
                    "event": { "select": { "id": true, "title": true } },
                },
            },
            "ids": found.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
        }));
        Ok(found)
    }

    async fn deliver(&self, r: &Claimed, now: i64) -> Result<(), String> {
        let notification = json!({
            "userId": r.user_id,
            "type": "REMINDER",
            "title": r.title,
            "message": format!("Reminder: {}", r.title),
            "priority": "NORMAL",
            "entityType": "REMINDER",
            "entityId": r.id,
        });
        let ops = json!([
            { "op": "notification.create", "args": { "data": notification } },
            { "op": "reminder.update", "args": { "where": { "id": r.id }, "data": { "status": "SENT", "sentAt": now, "lastError": null } } },
        ]);
        let vanished = {
            let mut state = self.state.borrow_mut();
            let gone = state.faults.vanish.contains(&r.id);
            if gone {
                state.reminders.retain(|row| row.id != r.id);
            }
            gone
        };
        if vanished {
            self.log(json!({ "op": "reminder.vanish", "id": r.id }));
        }
        let fault = self.state.borrow().faults.transaction.get(&r.id).cloned();
        let applied = fault.is_none()
            && self.update(&r.id, |row| {
                row.status = "SENT".into();
                row.sent_at = Some(now);
                row.last_error = Value::Null;
            });
        if applied {
            self.state.borrow_mut().notifications.push(notification);
        }
        self.log(json!({ "op": "$transaction", "ops": ops, "ok": applied }));
        match fault {
            Some(message) => Err(message),
            None if !applied => Err("Record to update not found.".into()),
            None => Ok(()),
        }
    }

    async fn retry(&self, id: &str, retry: &Retry) -> Result<(), String> {
        let data = match retry {
            Retry::Failed {
                retry_count,
                last_error,
            } => {
                json!({ "status": "FAILED", "retryCount": retry_count, "lastError": last_error })
            }
            Retry::Scheduled {
                retry_count,
                remind_at,
                last_error,
            } => {
                json!({ "status": "SCHEDULED", "retryCount": retry_count, "remindAt": remind_at, "lastError": last_error })
            }
        };
        let ok = self.update(id, |row| match retry {
            Retry::Failed {
                retry_count,
                last_error,
            } => {
                row.status = "FAILED".into();
                row.retry_count = *retry_count;
                row.last_error = last_error.clone();
            }
            Retry::Scheduled {
                retry_count,
                remind_at,
                last_error,
            } => {
                row.status = "SCHEDULED".into();
                row.retry_count = *retry_count;
                row.remind_at = *remind_at;
                row.last_error = last_error.clone();
            }
        });
        self.log(json!({ "op": "reminder.update", "args": { "where": { "id": id }, "data": data }, "ok": ok }));
        if ok {
            Ok(())
        } else {
            Err("Record to update not found.".into())
        }
    }

    async fn subscriptions(&self, user_id: &str) -> Result<Vec<Subscription>, String> {
        let found: Vec<Subscription> = self
            .state
            .borrow()
            .subs
            .iter()
            .filter(|s| s.user_id == user_id)
            .map(|s| Subscription {
                id: s.id.clone(),
                endpoint: s.endpoint.clone(),
                p256dh: s.p256dh.clone(),
                auth: s.auth.clone(),
            })
            .collect();
        self.log(json!({
            "op": "pushSubscription.findMany",
            "args": { "where": { "userId": user_id }, "select": { "id": true, "endpoint": true, "p256dh": true, "auth": true } },
            "ids": found.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
        }));
        Ok(found)
    }

    async fn delete_subscription(&self, id: &str) {
        let ok = {
            let mut state = self.state.borrow_mut();
            let index = state.subs.iter().position(|s| s.id == id);
            index.map(|i| state.subs.remove(i)).is_some()
        };
        self.log(
            json!({ "op": "pushSubscription.delete", "args": { "where": { "id": id } }, "ok": ok }),
        );
    }

    fn transport(&self, smtp: &Smtp) {
        let auth = smtp.auth.as_ref().map_or(
            Value::Null,
            |(user, pass)| json!({ "user": user, "pass": pass }),
        );
        self.log(json!({
            "op": "nodemailer.createTransport",
            "options": { "host": smtp.host, "port": js::number_to_string(smtp.port), "secure": smtp.secure, "auth": auth },
        }));
    }

    async fn send_mail(&self, _smtp: &Smtp, mail: &Mail) -> Result<(), String> {
        let fault = self.state.borrow().faults.mail.get(&mail.to).cloned();
        let mut entry = json!({
            "op": "nodemailer.sendMail",
            "message": { "from": mail.from, "to": mail.to, "subject": mail.subject, "text": mail.text, "html": mail.html },
        });
        if let (Some(message), Some(map)) = (&fault, entry.as_object_mut()) {
            map.insert("error".into(), message.clone().into());
        }
        self.log(entry);
        fault.map_or(Ok(()), Err)
    }

    fn vapid_details(&self, vapid: &Vapid) -> Result<(), String> {
        self.log(json!({ "op": "webpush.setVapidDetails", "args": [vapid.subject, vapid.public_key, vapid.private_key] }));
        Ok(())
    }

    async fn send_push(
        &self,
        _vapid: &Vapid,
        sub: &Subscription,
        payload: &str,
    ) -> Result<(), Option<u16>> {
        let fault = self.state.borrow().faults.push.get(&sub.endpoint).copied();
        let status = match fault {
            None => Value::from(201),
            Some(code) => code.map_or(Value::Null, Value::from),
        };
        self.log(json!({
            "op": "webpush.sendNotification",
            "subscription": { "endpoint": sub.endpoint, "keys": { "p256dh": sub.p256dh, "auth": sub.auth } },
            "payload": payload,
            "statusCode": status,
        }));
        fault.map_or(Ok(()), Err)
    }
}

// ---------- scenario validation (the shim's: any mismatch is `TypeError: invalid scenario`) ----------

type Obj = Map<String, Value>;

fn invalid() -> String {
    INVALID.into()
}

fn parse(input: &str) -> Result<Value, String> {
    // serde_json refuses exactly what JSON.parse refuses, plus lone surrogate escapes, numbers
    // beyond f64 and nesting past 128, which the shim's checks refuse anyway.
    serde_json::from_str(input).map_err(|_| invalid())
}

fn obj<'a>(
    value: Option<&'a Value>,
    required: &[&str],
    optional: &[&str],
) -> Result<&'a Obj, String> {
    let o = value.and_then(Value::as_object).ok_or_else(invalid)?;
    let known = |k: &str| required.contains(&k) || optional.contains(&k);
    if required.iter().any(|k| !o.contains_key(*k)) || o.keys().any(|k| !known(k)) {
        return Err(invalid());
    }
    Ok(o)
}

fn string(value: Option<&Value>) -> Result<String, String> {
    value
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(invalid)
}

/// `Number.isInteger(v) && lo <= v && v <= hi` on a JSON number (`1.0` and `1e3` count).
fn int(value: Option<&Value>, lo: i64, hi: i64) -> Result<i64, String> {
    let x = value.and_then(Value::as_f64).ok_or_else(invalid)?;
    if x.fract() != 0.0 || x < lo as f64 || x > hi as f64 {
        return Err(invalid());
    }
    Ok(x as i64)
}

fn nullable<T>(
    value: Option<&Value>,
    item: impl Fn(Option<&Value>) -> Result<T, String>,
) -> Result<Option<T>, String> {
    match value {
        None | Some(Value::Null) => Ok(None),
        some => item(some).map(Some),
    }
}

fn list(value: Option<&Value>) -> Result<&[Value], String> {
    match value {
        None => Ok(&[]),
        Some(Value::Array(items)) => Ok(items),
        Some(_) => Err(invalid()),
    }
}

fn entries(value: Option<&Value>) -> Result<Vec<(&String, &Value)>, String> {
    match value {
        None => Ok(Vec::new()),
        Some(Value::Object(map)) => Ok(map.iter().collect()),
        Some(_) => Err(invalid()),
    }
}

fn unique<'a>(values: impl Iterator<Item = &'a String>) -> Result<(), String> {
    let mut seen = HashSet::new();
    if values.into_iter().all(|v| seen.insert(v)) {
        Ok(())
    } else {
        Err(invalid())
    }
}

fn env_of(value: Option<&Value>) -> Result<HashMap<String, String>, String> {
    let mut env = HashMap::new();
    for (key, v) in entries(value)? {
        if !ENV_KEYS.contains(&key.as_str()) {
            return Err(invalid());
        }
        env.insert(key.clone(), string(Some(v))?);
    }
    Ok(env)
}

fn faults_of(value: Option<&Value>, allowed: &[&str]) -> Result<Faults, String> {
    let empty = Map::new();
    let f = match value {
        None => &empty,
        some => obj(some, &[], allowed)?,
    };
    let mut faults = Faults::default();
    for item in list(f.get("claimLost"))? {
        faults.claim_lost.insert(string(Some(item))?);
    }
    for item in list(f.get("vanish"))? {
        faults.vanish.insert(string(Some(item))?);
    }
    for (key, v) in entries(f.get("mail"))? {
        faults.mail.insert(key.clone(), string(Some(v))?);
    }
    for (key, v) in entries(f.get("transaction"))? {
        faults.transaction.insert(key.clone(), string(Some(v))?);
    }
    for (key, v) in entries(f.get("push"))? {
        let status =
            nullable(Some(v), |v| int(v, 100, 599))?.map(|s| u16::try_from(s).unwrap_or(0));
        faults.push.insert(key.clone(), status);
    }
    Ok(faults)
}

fn subs_of(value: Option<&Value>) -> Result<Vec<SubRow>, String> {
    let subs = list(value)?
        .iter()
        .map(|v| {
            let s = obj(
                Some(v),
                &["id", "userId", "endpoint", "p256dh", "auth"],
                &[],
            )?;
            Ok(SubRow {
                id: string(s.get("id"))?,
                user_id: string(s.get("userId"))?,
                endpoint: string(s.get("endpoint"))?,
                p256dh: string(s.get("p256dh"))?,
                auth: string(s.get("auth"))?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    unique(subs.iter().map(|s| &s.id))?;
    unique(subs.iter().map(|s| &s.endpoint))?;
    Ok(subs)
}

/// JS string order (UTF-16 code units).
fn utf16_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

fn outcome(result: Result<Value, JsError>) -> Obj {
    let mut out = Map::new();
    match result {
        Ok(value) => out.insert("result".into(), value),
        Err(e) => out.insert("error".into(), e.to_value()),
    };
    out
}

// ---------- bridge exports ----------

/// Port of `isAllowedPushEndpoint` (`workers/reminders/src/index.ts:31`). The WHATWG URL parser
/// reads lone surrogates as U+FFFD.
pub fn is_allowed_push_endpoint(value: serde_json::Value) -> Result<bool, String> {
    Ok(js::string_units(&value)
        .is_some_and(|units| allowed_push_endpoint(&String::from_utf16_lossy(&units))))
}

/// Port of `processDueRemindersOnce` (`workers/reminders/src/index.bridge.ts`).
pub async fn process_due_reminders_once(input: String) -> Result<serde_json::Value, String> {
    let s = parse(&input)?;
    let s = obj(
        Some(&s),
        &["now", "users", "reminders"],
        &["batchSize", "env", "pushSubscriptions", "faults"],
    )?;
    let now = int(s.get("now"), 0, TIME_MAX)?;
    let batch_size = match s.get("batchSize") {
        None => BATCH_SIZE,
        some => int(some, 1, 1000)?,
    };
    let env = env_of(s.get("env"))?;
    let users = list(s.get("users"))?
        .iter()
        .map(|v| {
            let u = obj(Some(v), &["id", "email", "timezone"], &[])?;
            Ok(User {
                id: string(u.get("id"))?,
                email: string(u.get("email"))?,
                timezone: string(u.get("timezone"))?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    unique(users.iter().map(|u| &u.id))?;
    unique(users.iter().map(|u| &u.email))?;
    let has_user = |id: &String| users.iter().any(|u| &u.id == id);
    let reminders = list(s.get("reminders"))?
        .iter()
        .map(|v| {
            let r = obj(
                Some(v),
                &[
                    "id",
                    "userId",
                    "title",
                    "remindAt",
                    "channel",
                    "status",
                    "retryCount",
                    "updatedAt",
                ],
                &["lastError", "sentAt"],
            )?;
            let row = Row {
                id: string(r.get("id"))?,
                user_id: string(r.get("userId"))?,
                title: string(r.get("title"))?,
                remind_at: int(r.get("remindAt"), 0, TIME_MAX)?,
                channel: string(r.get("channel"))?,
                status: string(r.get("status"))?,
                retry_count: int(r.get("retryCount"), 0, 100)?,
                updated_at: Stamp::At(int(r.get("updatedAt"), 0, TIME_MAX)?),
                last_error: nullable(r.get("lastError"), string)?
                    .map_or(Value::Null, Value::String),
                sent_at: nullable(r.get("sentAt"), |v| int(v, 0, TIME_MAX))?,
            };
            if has_user(&row.user_id) {
                Ok(row)
            } else {
                Err(invalid())
            }
        })
        .collect::<Result<Vec<_>, String>>()?;
    unique(reminders.iter().map(|r| &r.id))?;
    let subs = subs_of(s.get("pushSubscriptions"))?;
    if !subs.iter().all(|sub| has_user(&sub.user_id)) {
        return Err(invalid());
    }
    let faults = faults_of(
        s.get("faults"),
        &["claimLost", "vanish", "mail", "transaction", "push"],
    )?;

    let mem = Mem::new(State {
        env,
        users,
        reminders,
        subs,
        faults,
        ..State::default()
    });
    let result = futures::executor::block_on(process_due(&mem, now, batch_size));
    let state = mem.state.borrow();
    let mut out = outcome(result.map(Value::from).map_err(JsError::error));
    out.insert("calls".into(), Value::Array(state.calls.clone()));
    let mut ids: Vec<&String> = state.groups.keys().collect();
    ids.sort_by(|a, b| utf16_cmp(a, b));
    let groups = ids
        .into_iter()
        .map(|id| json!({ "id": id, "log": state.groups[id] }))
        .collect();
    out.insert("reminders".into(), Value::Array(groups));
    let mut notifications = state.notifications.clone();
    notifications.sort_by(|a, b| {
        utf16_cmp(
            a["entityId"].as_str().unwrap_or(""),
            b["entityId"].as_str().unwrap_or(""),
        )
    });
    out.insert(
        "state".into(),
        json!({
            "reminders": state.reminders.iter().map(Row::to_value).collect::<Vec<_>>(),
            "notifications": notifications,
            "pushSubscriptions": state.subs.iter().map(SubRow::to_value).collect::<Vec<_>>(),
        }),
    );
    Ok(Value::Object(out))
}

/// Port of `sendPushToUserOnce` (`workers/reminders/src/index.bridge.ts`).
pub async fn send_push_to_user_once(input: String) -> Result<serde_json::Value, String> {
    let s = parse(&input)?;
    let s = obj(
        Some(&s),
        &["userId", "payload"],
        &["env", "pushSubscriptions", "faults"],
    )?;
    let user_id = string(s.get("userId"))?;
    let p = obj(s.get("payload"), &["title", "body", "url"], &[])?;
    let (title, body, url) = (
        string(p.get("title"))?,
        string(p.get("body"))?,
        string(p.get("url"))?,
    );
    let env = env_of(s.get("env"))?;
    let subs = subs_of(s.get("pushSubscriptions"))?;
    let faults = faults_of(s.get("faults"), &["push"])?;

    let mem = Mem::new(State {
        env,
        subs,
        faults,
        ..State::default()
    });
    let result =
        futures::executor::block_on(send_push_to_user(&mem, &user_id, &title, &body, &url));
    let state = mem.state.borrow();
    let mut out = outcome(result.map(Value::from));
    out.insert("calls".into(), Value::Array(state.calls.clone()));
    out.insert(
        "state".into(),
        json!({ "pushSubscriptions": state.subs.iter().map(SubRow::to_value).collect::<Vec<_>>() }),
    );
    Ok(Value::Object(out))
}

/// Port of `sendReminderEmailOnce` (`workers/reminders/src/index.bridge.ts`).
pub async fn send_reminder_email_once(input: String) -> Result<serde_json::Value, String> {
    let s = parse(&input)?;
    let s = obj(
        Some(&s),
        &["email", "title", "remindAt", "timezone"],
        &["env", "faults"],
    )?;
    let email = string(s.get("email"))?;
    let title = string(s.get("title"))?;
    let remind_at = int(s.get("remindAt"), 0, TIME_MAX)?;
    let timezone = string(s.get("timezone"))?;
    let env = env_of(s.get("env"))?;
    let faults = faults_of(s.get("faults"), &["mail"])?;

    let mem = Mem::new(State {
        env,
        faults,
        ..State::default()
    });
    let result = futures::executor::block_on(send_reminder_email(
        &mem, &email, &title, remind_at, &timezone,
    ));
    let state = mem.state.borrow();
    let mut out = match result {
        Ok(()) => {
            let mut ok = Map::new();
            ok.insert("ok".into(), true.into());
            ok
        }
        Err(e) => outcome(Err(e)),
    };
    out.insert("calls".into(), Value::Array(state.calls.clone()));
    Ok(Value::Object(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlist_matches_the_original_tests() {
        for ok in [
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/x",
            "https://web.push.apple.com/x",
            "https://wns2-db5.notify.windows.com/w/?token=x",
            "HTTPS://FCM.GOOGLEAPIS.COM./x",
            "https://fcm.googleapis.com:443/x",
        ] {
            assert!(allowed_push_endpoint(ok), "{ok}");
        }
        for bad in [
            "http://fcm.googleapis.com/fcm/send/abc",
            "https://127.0.0.1/push",
            "https://[::1]/push",
            "https://192.168.1.10/push",
            "https://169.254.169.254/latest/meta-data/",
            "https://push.example.com/abc",
            "https://fcm.googleapis.com.evil.example/fcm/send/abc",
            "https://evilnotify.windows.com/w",
            "https://user@fcm.googleapis.com/x",
            "https://fcm.googleapis.com:8443/x",
            "not-a-url",
        ] {
            assert!(!allowed_push_endpoint(bad), "{bad}");
        }
        assert!(
            blocked_host("100.64.0.1")
                && blocked_host("100.127.1.1")
                && !blocked_host("100.128.0.1")
        );
        assert!(
            blocked_host("172.16.0.1") && blocked_host("172.31.0.1") && !blocked_host("172.32.0.1")
        );
    }

    #[test]
    fn formats_like_icu_en_us_medium_short() {
        let at = 1_797_962_640_000; // 2026-12-22T18:04:00Z
        assert_eq!(
            format_reminder_time(at, "Asia/Tashkent").unwrap(),
            "Dec 22, 2026, 11:04 PM"
        );
        assert_eq!(
            format_reminder_time(0, "UTC").unwrap(),
            "Jan 1, 1970, 12:00 AM"
        );
        assert_eq!(
            format_reminder_time(0, "+0545").unwrap(),
            "Jan 1, 1970, 5:45 AM"
        );
        assert_eq!(
            format_reminder_time(0, "EST").unwrap(),
            "Dec 31, 1969, 7:00 PM"
        );
        assert_eq!(
            format_reminder_time(0, "Z").unwrap_err(),
            JsError {
                name: "RangeError",
                message: "Invalid time zone specified: Z".into()
            }
        );
    }

    #[test]
    fn number_follows_ecmascript() {
        assert_eq!(string_to_number(" 0x1d1 "), 465.0);
        assert_eq!(string_to_number(""), 0.0);
        assert!(string_to_number("1_000").is_nan());
        assert_eq!(string_to_number("-Infinity"), f64::NEG_INFINITY);
        assert!(string_to_number("infinity").is_nan());
        assert_eq!(string_to_number("1e3"), 1000.0);
    }

    #[test]
    fn telegram_retries_then_fails() {
        let out = futures::FutureExt::now_or_never(process_due_reminders_once(
            json!({
                "now": 1_000_000,
                "users": [{ "id": "u", "email": "e@x", "timezone": "" }],
                "reminders": [{ "id": "r", "userId": "u", "title": "t", "remindAt": 0, "channel": "TELEGRAM",
                                "status": "SCHEDULED", "retryCount": 1, "updatedAt": 0 }],
            })
            .to_string(),
        ))
        .unwrap()
        .unwrap();
        assert_eq!(out["result"], 0);
        let row = &out["state"]["reminders"][0];
        assert_eq!(row["status"], "SCHEDULED");
        assert_eq!(row["retryCount"], 2);
        assert_eq!(row["remindAt"], 1_000_000 + 2 * 60_000);
        assert_eq!(row["lastError"], "Telegram channel is not supported");
        assert_eq!(
            futures::FutureExt::now_or_never(process_due_reminders_once("{}".into()))
                .unwrap()
                .unwrap_err(),
            INVALID
        );
    }
}
