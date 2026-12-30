//! JS bindings for `apps/api/src/common/metrics/metrics-store.bridge.ts`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod js;
pub mod port;

/// mimalloc: faster than the system allocator per call, and batches on all cores do not
/// serialize on it.
#[cfg(feature = "global-allocator")]
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// Class `MetricsStore`.
#[napi(js_name = "MetricsStore")]
pub struct MetricsStore {
    inner: port::MetricsStore,
}

#[napi]
impl MetricsStore {
    #[napi(constructor)]
    pub fn new() -> napi::Result<Self> {
        crate::run(move || {
            let out = port::MetricsStore::new()?;
            Ok(Self { inner: out })
        })
    }

    #[napi(js_name = "recordHttpRequest")]
    pub fn record_http_request(
        &mut self,
        method: String,
        route: String,
        status: f64,
        duration_ms: f64,
    ) -> napi::Result<()> {
        let inner = &mut self.inner;
        crate::run(move || {
            inner.record_http_request(method, route, status, duration_ms)?;
            Ok(())
        })
    }

    #[napi(js_name = "recordEmailFailure")]
    pub fn record_email_failure(&mut self) -> napi::Result<()> {
        let inner = &mut self.inner;
        crate::run(move || {
            inner.record_email_failure()?;
            Ok(())
        })
    }

    #[napi(js_name = "emailFailuresTotal")]
    pub fn email_failures_total(&mut self) -> napi::Result<f64> {
        let inner = &mut self.inner;
        crate::run(move || {
            let out = inner.email_failures_total()?;
            Ok(out)
        })
    }

    #[napi(js_name = "render")]
    pub fn render(&mut self, reminders: String, uptime_seconds: f64) -> napi::Result<String> {
        let inner = &mut self.inner;
        crate::run(move || {
            let reminders = crate::js::from_json(&reminders)?;
            let out = inner.render(reminders, uptime_seconds)?;
            Ok(out)
        })
    }
}
