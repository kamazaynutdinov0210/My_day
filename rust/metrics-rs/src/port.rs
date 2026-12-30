//! The Rust port of `apps/api/src/common/metrics/metrics-store.bridge.ts`, the methods-only shim
//! over `MetricsService` (`apps/api/src/common/metrics/metrics.service.ts`, ADR-022).
//!
//! `render` takes the process uptime as an argument (the shim pins `process.uptime()` to it), so
//! the caller supplies its own uptime. Keys sort with ICU root collation, as V8's
//! `localeCompare` does under the `en-US` default locale.

#![forbid(unsafe_code)]

use std::cmp::Ordering;
use std::sync::LazyLock;

use icu_collator::options::CollatorOptions;
use icu_collator::{Collator, CollatorBorrowed};
use indexmap::IndexMap;
use serde_json::Value;

use super::js;

/// `String.prototype.localeCompare` with no locale argument: ICU's default (root) collation,
/// tertiary strength, punctuation not ignored.
static COLLATOR: LazyLock<CollatorBorrowed<'static>> = LazyLock::new(|| {
    Collator::try_new(Default::default(), CollatorOptions::default())
        .expect("ICU root collation data is compiled in")
});

#[derive(Clone, Copy, Default)]
struct RouteStats {
    count: f64,
    duration_sum_seconds: f64,
}

/// Port of class `MetricsStore` (`apps/api/src/common/metrics/metrics-store.bridge.ts:10`): holds the instance state.
#[derive(Default)]
pub struct MetricsStore {
    /// Keyed by `"<method> <route> <status>"`, in insertion order like a JS `Map`.
    http_requests: IndexMap<String, RouteStats>,
    email_failures: f64,
}

impl MetricsStore {
    /// Port of `MetricsStore` constructor (`apps/api/src/common/metrics/metrics-store.bridge.ts:10`).
    pub fn new() -> Result<Self, String> {
        Ok(Self::default())
    }

    /// Port of `MetricsStore.recordHttpRequest` (`apps/api/src/common/metrics/metrics-store.bridge.ts:13`).
    pub fn record_http_request(
        &mut self,
        method: String,
        route: String,
        status: f64,
        duration_ms: f64,
    ) -> Result<(), String> {
        let key = format!("{method} {route} {}", js::number_to_string(status));
        let stats = self.http_requests.entry(key).or_default();
        stats.count += 1.0;
        stats.duration_sum_seconds += duration_ms / 1000.0;
        Ok(())
    }

    /// Port of `MetricsStore.recordEmailFailure` (`apps/api/src/common/metrics/metrics-store.bridge.ts:17`).
    pub fn record_email_failure(&mut self) -> Result<(), String> {
        self.email_failures += 1.0;
        Ok(())
    }

    /// Port of `MetricsStore.emailFailuresTotal` (`apps/api/src/common/metrics/metrics-store.bridge.ts:21`).
    pub fn email_failures_total(&mut self) -> Result<f64, String> {
        Ok(self.email_failures)
    }

    /// Port of `MetricsStore.render` (`apps/api/src/common/metrics/metrics-store.bridge.ts:25`).
    pub fn render(&mut self, reminders: Value, uptime_seconds: f64) -> Result<String, String> {
        let mut lines: Vec<String> = Vec::new();
        let entries = self.sorted_entries();

        lines.push(
            "# HELP http_requests_total Total HTTP requests by method, route pattern and status."
                .into(),
        );
        lines.push("# TYPE http_requests_total counter".into());
        for (key, stats) in &entries {
            let labels = labels_for(key);
            lines.push(format!(
                "http_requests_total{{{labels}}} {}",
                js::number_to_string(stats.count)
            ));
        }

        lines.push(
            "# HELP http_request_duration_seconds Total time spent handling HTTP requests.".into(),
        );
        lines.push("# TYPE http_request_duration_seconds summary".into());
        for (key, stats) in &entries {
            let labels = labels_for(key);
            lines.push(format!(
                "http_request_duration_seconds_sum{{{labels}}} {}",
                js::number_to_string(stats.duration_sum_seconds)
            ));
            lines.push(format!(
                "http_request_duration_seconds_count{{{labels}}} {}",
                js::number_to_string(stats.count)
            ));
        }

        let due_lag_seconds = js_to_string(&field(&reminders, "dueLagSeconds")?);
        lines.push("# HELP reminders_due_lag_seconds Age in seconds of the oldest due, undelivered reminder (0 when none are due).".into());
        lines.push("# TYPE reminders_due_lag_seconds gauge".into());
        lines.push(format!("reminders_due_lag_seconds {due_lag_seconds}"));

        let failed = js_to_string(&field(&reminders, "failed")?);
        lines.push(
            "# HELP reminders_failed_total Reminders currently in FAILED status in the database."
                .into(),
        );
        lines.push("# TYPE reminders_failed_total gauge".into());
        lines.push(format!("reminders_failed_total {failed}"));

        lines.push(
            "# HELP emails_failed_total Emails whose send failed in this process (MailService)."
                .into(),
        );
        lines.push("# TYPE emails_failed_total counter".into());
        lines.push(format!(
            "emails_failed_total {}",
            js::number_to_string(self.email_failures)
        ));

        let outbound_pending = js_to_string(&or_zero(field(&reminders, "outboundPending")?));
        lines.push(
            "# HELP outbound_emails_pending Queued/processing outbox emails in the database (V2-16)."
                .into(),
        );
        lines.push("# TYPE outbound_emails_pending gauge".into());
        lines.push(format!("outbound_emails_pending {outbound_pending}"));

        let outbound_failed = js_to_string(&or_zero(field(&reminders, "outboundFailed")?));
        lines.push(
            "# HELP outbound_emails_failed Outbox emails exhausted retries in the database (V2-16)."
                .into(),
        );
        lines.push("# TYPE outbound_emails_failed gauge".into());
        lines.push(format!("outbound_emails_failed {outbound_failed}"));

        lines.push("# HELP process_uptime_seconds Process uptime in seconds.".into());
        lines.push("# TYPE process_uptime_seconds gauge".into());
        lines.push(format!(
            "process_uptime_seconds {}",
            js::number_to_string(js::math_round(uptime_seconds))
        ));

        Ok(format!("{}\n", lines.join("\n")))
    }

    /// Entries sorted by key with `localeCompare`; a stable sort, so keys the collation calls
    /// equal keep insertion order, as V8's sort does.
    fn sorted_entries(&self) -> Vec<(String, RouteStats)> {
        let mut entries: Vec<(String, RouteStats)> = self
            .http_requests
            .iter()
            .map(|(k, v)| (k.clone(), *v))
            .collect();
        entries.sort_by(|(a, _), (b, _)| locale_compare(a, b));
        entries
    }
}

fn locale_compare(a: &str, b: &str) -> Ordering {
    COLLATOR.compare(a, b)
}

/// `const [method, route, status] = key.split(' ')`, then the escaped label list.
fn labels_for(key: &str) -> String {
    let mut parts = key.split(' ');
    let method = parts.next().unwrap_or_default();
    let route = parts.next().unwrap_or_default();
    let status = parts.next().unwrap_or_default();
    format!(
        "method=\"{}\",route=\"{}\",status=\"{}\"",
        escape_label(method),
        escape_label(route),
        escape_label(status)
    )
}

fn escape_label(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
}

/// Whether a structured value is one of the bridge's markers for a non-JSON JS value
/// (`{"$num": ..}`, `{"$undefined": true}`, ...) rather than a plain object.
fn marker(value: &Value) -> Option<(&str, &Value)> {
    let object = value.as_object().filter(|o| o.len() == 1)?;
    let (key, inner) = object.iter().next()?;
    matches!(
        key.as_str(),
        "$num" | "$undefined" | "$utf16" | "$regexp" | "$bigint" | "$date"
    )
    .then_some((key.as_str(), inner))
}

/// `reminders.<name>`: a missing property reads as `undefined`; `null` and `undefined` throw.
fn field(reminders: &Value, name: &str) -> Result<Value, String> {
    if reminders.is_null() {
        return Err(format!(
            "TypeError: Cannot read properties of null (reading '{name}')"
        ));
    }
    if js::is_undefined(reminders) {
        return Err(format!(
            "TypeError: Cannot read properties of undefined (reading '{name}')"
        ));
    }
    if marker(reminders).is_some() {
        return Ok(js::undefined());
    }
    Ok(match reminders {
        Value::Object(object) => object.get(name).cloned().unwrap_or_else(js::undefined),
        _ => js::undefined(),
    })
}

/// `value ?? 0`.
fn or_zero(value: Value) -> Value {
    if value.is_null() || js::is_undefined(&value) {
        Value::from(0)
    } else {
        value
    }
}

/// JS `String(value)`, what a template literal prints.
fn js_to_string(value: &Value) -> String {
    if let Some(n) = js::as_number(value) {
        return js::number_to_string(n);
    }
    if let Some((kind, inner)) = marker(value) {
        return match kind {
            "$undefined" => "undefined".into(),
            "$utf16" => js::string_units(value)
                .map(|units| String::from_utf16_lossy(&units))
                .unwrap_or_default(),
            "$bigint" => inner.as_str().unwrap_or_default().to_string(),
            "$regexp" => js::RegExp::from_value(value)
                .map(|r| format!("/{}/{}", r.source, r.flags))
                .unwrap_or_default(),
            _ => "[object Object]".into(),
        };
    }
    match value {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| {
                if item.is_null() || js::is_undefined(item) {
                    String::new()
                } else {
                    js_to_string(item)
                }
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".into(),
        Value::Number(_) => unreachable!("numbers are handled by js::as_number"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_like_the_service_spec() {
        let mut m = MetricsStore::new().unwrap();
        m.record_http_request("GET".into(), "/api/tasks/:id".into(), 200.0, 12.0)
            .unwrap();
        m.record_http_request("GET".into(), "/api/tasks/:id".into(), 200.0, 8.0)
            .unwrap();
        m.record_http_request("POST".into(), "/api/auth/login".into(), 401.0, 250.0)
            .unwrap();
        let out = m
            .render(serde_json::json!({"dueLagSeconds": 42, "failed": 2}), 3.6)
            .unwrap();
        assert!(out.contains(
            "http_requests_total{method=\"GET\",route=\"/api/tasks/:id\",status=\"200\"} 2\n"
        ));
        assert!(out.contains("http_request_duration_seconds_sum{method=\"GET\",route=\"/api/tasks/:id\",status=\"200\"} 0.02\n"));
        assert!(out.contains("reminders_due_lag_seconds 42\n"));
        assert!(out.contains("outbound_emails_pending 0\n"));
        assert!(out.ends_with("process_uptime_seconds 4\n"));
    }

    #[test]
    fn escapes_label_values() {
        let mut m = MetricsStore::new().unwrap();
        m.record_http_request("GET".into(), "/weird\"route\\x".into(), 200.0, 1.0)
            .unwrap();
        let out = m
            .render(serde_json::json!({"dueLagSeconds": 0, "failed": 0}), 0.0)
            .unwrap();
        assert!(out.contains("route=\"/weird\\\"route\\\\x\""));
    }
}
