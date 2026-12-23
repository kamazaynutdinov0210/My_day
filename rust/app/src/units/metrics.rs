//! Axum side of `apps/api/src/common/metrics/` (ADR-022).
//!
//! `MetricsService` becomes `Metrics`, shared state around the gated port in
//! `rust/metrics-rs/src/port.rs` (compiled in here as-is, with its generated JS helpers).
//! `MetricsInterceptor` becomes `track`, a route middleware: add it with [`layer`] once the
//! router has Rust routes (`Router::route_layer` panics on a router without routes).

#![cfg_attr(
    not(test),
    expect(dead_code, reason = "wired once routes are ported off the original")
)]

use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

use axum::Router;
use axum::extract::{MatchedPath, Request, State};
use axum::http::Method;
use axum::middleware::{self, Next};
use axum::response::Response;
use serde_json::Value;

#[path = "../../../metrics-rs/src/js.rs"]
#[allow(dead_code, reason = "generated helpers; the port uses a few of them")]
mod js;
#[path = "../../../metrics-rs/src/port.rs"]
mod port;

/// Marks a response made by a guard (auth, throttling) that rejected the request. Nest runs
/// guards before interceptors, so `MetricsInterceptor` never sees such a request.
#[derive(Clone, Copy, Debug)]
pub struct GuardRejected;

/// Marks an error response (`HttpError`). `MetricsInterceptor` reads `res.statusCode` before
/// the exception filter sets it, so an error is recorded with the route's success status
/// (Nest's default: 201 for POST, 200 otherwise; the API has no `@HttpCode`).
#[derive(Clone, Copy, Debug)]
pub struct ErrorResponse;

/// `MetricsService`: one per process, cloned into every handler that needs it.
#[derive(Clone)]
pub struct Metrics(Arc<Inner>);

struct Inner {
    store: Mutex<port::MetricsStore>,
    started: Instant,
}

impl Default for Metrics {
    fn default() -> Self {
        Self::new()
    }
}

impl Metrics {
    pub fn new() -> Self {
        Self(Arc::new(Inner {
            store: Mutex::new(port::MetricsStore::default()),
            started: Instant::now(),
        }))
    }

    fn store(&self) -> std::sync::MutexGuard<'_, port::MetricsStore> {
        self.0.store.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn record_http_request(&self, method: &str, route: &str, status: u16, duration_ms: f64) {
        let _ = self.store().record_http_request(
            method.to_owned(),
            route.to_owned(),
            f64::from(status),
            duration_ms,
        );
    }

    pub fn record_email_failure(&self) {
        let _ = self.store().record_email_failure();
    }

    pub fn email_failures_total(&self) -> f64 {
        self.store().email_failures_total().unwrap_or_default()
    }

    /// Prometheus text for `GET /api/health/metrics`; `reminders` holds `dueLagSeconds`,
    /// `failed` and optionally `outboundPending`, `outboundFailed`.
    pub fn render(&self, reminders: Value) -> Result<String, String> {
        let uptime = self.0.started.elapsed().as_secs_f64();
        self.store().render(reminders, uptime)
    }
}

/// Adds [`track`] to every route of `router` (not to its fallback).
pub fn layer<S: Clone + Send + Sync + 'static>(router: Router<S>, metrics: Metrics) -> Router<S> {
    router.route_layer(middleware::from_fn_with_state(metrics, track))
}

/// `MetricsInterceptor.intercept`: records method, route pattern, status and duration.
pub async fn track(State(metrics): State<Metrics>, request: Request, next: Next) -> Response {
    let started = Instant::now();
    let method = request.method().clone();
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|path| express_route(path.as_str()));
    let response = next.run(request).await;
    let Some(route) = route else {
        return response;
    };
    if response.extensions().get::<GuardRejected>().is_some() {
        return response;
    }
    let status = if response.extensions().get::<ErrorResponse>().is_some() {
        if method == Method::POST { 201 } else { 200 }
    } else {
        response.status().as_u16()
    };
    let duration_ms = started.elapsed().as_secs_f64() * 1000.0;
    metrics.record_http_request(method.as_str(), &route, status, duration_ms);
    response
}

/// An Axum route pattern as Express writes it: `{id}` becomes `:id`, `{*rest}` becomes `*rest`.
fn express_route(pattern: &str) -> String {
    let mut out = String::with_capacity(pattern.len());
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        if c != '{' {
            out.push(c);
            continue;
        }
        let name: String = chars.by_ref().take_while(|&c| c != '}').collect();
        match name.strip_prefix('*') {
            Some(rest) => {
                out.push('*');
                out.push_str(rest);
            }
            None => {
                out.push(':');
                out.push_str(&name);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::StatusCode;
    use axum::response::IntoResponse;
    use axum::routing::{get, post};
    use serde_json::json;
    use tower::ServiceExt as _;

    fn app(metrics: &Metrics) -> Router {
        let router = Router::new()
            .route("/api/tasks/{id}", get(|| async { "ok" }))
            .route(
                "/api/tasks",
                post(|| async {
                    let mut r = StatusCode::BAD_REQUEST.into_response();
                    r.extensions_mut().insert(ErrorResponse);
                    r
                }),
            )
            .route(
                "/api/me",
                get(|| async {
                    let mut r = StatusCode::UNAUTHORIZED.into_response();
                    r.extensions_mut().insert(GuardRejected);
                    r
                }),
            )
            .fallback(|| async { StatusCode::NOT_FOUND });
        layer(router, metrics.clone())
    }

    async fn call(app: Router, method: &str, uri: &str) -> StatusCode {
        let request = Request::builder()
            .method(method)
            .uri(uri)
            .body(Body::empty())
            .unwrap();
        app.oneshot(request).await.unwrap().status()
    }

    fn lines(metrics: &Metrics) -> Vec<String> {
        metrics
            .render(json!({ "dueLagSeconds": 0, "failed": 0 }))
            .unwrap()
            .lines()
            .filter(|l| l.starts_with("http_requests_total{"))
            .map(str::to_owned)
            .collect()
    }

    #[test]
    fn express_route_patterns() {
        assert_eq!(express_route("/api/tasks/{id}"), "/api/tasks/:id");
        assert_eq!(express_route("/a/{x}/b/{*rest}"), "/a/:x/b/*rest");
        assert_eq!(express_route("/api/health"), "/api/health");
    }

    #[tokio::test]
    async fn records_like_the_interceptor() {
        let metrics = Metrics::new();
        assert_eq!(
            call(app(&metrics), "GET", "/api/tasks/7").await,
            StatusCode::OK
        );
        assert_eq!(
            call(app(&metrics), "GET", "/api/tasks/8").await,
            StatusCode::OK
        );
        // Error: recorded with the route's success status, as Nest's interceptor sees it.
        assert_eq!(
            call(app(&metrics), "POST", "/api/tasks").await,
            StatusCode::BAD_REQUEST
        );
        // Guard rejection and unmatched routes: never reach the interceptor.
        assert_eq!(
            call(app(&metrics), "GET", "/api/me").await,
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            call(app(&metrics), "GET", "/nope").await,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            lines(&metrics),
            [
                "http_requests_total{method=\"GET\",route=\"/api/tasks/:id\",status=\"200\"} 2",
                "http_requests_total{method=\"POST\",route=\"/api/tasks\",status=\"201\"} 1",
            ]
        );
    }

    #[test]
    fn email_failures_and_render() {
        let metrics = Metrics::new();
        metrics.record_email_failure();
        assert_eq!(metrics.email_failures_total(), 1.0);
        let out = metrics
            .render(json!({ "dueLagSeconds": 1.5, "failed": 2 }))
            .unwrap();
        assert!(out.contains("emails_failed_total 1\n"));
        assert!(out.contains("reminders_due_lag_seconds 1.5\n"));
        assert!(out.ends_with("process_uptime_seconds 0\n"));
        assert_eq!(
            metrics.render(Value::Null).unwrap_err(),
            "TypeError: Cannot read properties of null (reading 'dueLagSeconds')"
        );
    }
}
