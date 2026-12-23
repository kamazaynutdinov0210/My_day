//! Axum side of `apps/desktop/src/local-proxy.ts` (user decision 2026-12-22).
//!
//! The final exe serves the API and the web build from one embedded Axum server, so the loopback
//! proxy's forwarding goes away. What stays is what the API saw through it: an `/api` request with a
//! foreign `Origin` gets the proxy's 403 before any handler runs, and every other `/api` request
//! carries the headers the proxy set (`host`, `x-myday-local-token`, `x-forwarded-*`). The Origin
//! check is the gated port in `rust/local-proxy-rs/src/port.rs`, compiled in here as-is. Two rules
//! are stricter than Node (ADR-026): raw-path `/api` is guarded too, and non-`/api` requests lose
//! the trusted headers.

#![cfg_attr(
    not(test),
    expect(dead_code, reason = "wired by the Tauri entry (wave 11), see ADR-019")
)]

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

#[path = "../../../local-proxy-rs/src/js.rs"]
#[allow(dead_code, reason = "generated helpers; the port uses a few of them")]
mod js;
#[path = "../../../local-proxy-rs/src/port.rs"]
mod port;

/// `startLocalProxy`'s options that reach the API: the proxy's own port and the session token.
#[derive(Clone, Debug)]
pub struct LocalProxy {
    port: u16,
    origin: String,
    token: String,
}

impl LocalProxy {
    pub fn new(proxy_port: u16, token: String) -> Arc<Self> {
        Arc::new(Self {
            port: proxy_port,
            origin: format!("http://127.0.0.1:{proxy_port}"),
            token,
        })
    }

    /// `proxyOrigin`.
    pub fn origin(&self) -> &str {
        &self.origin
    }
}

/// `req.headers[name]` as Node gives it: values decoded as latin1, repeats joined with `", "`
/// (Node keeps only the first `host`).
fn node_header(headers: &HeaderMap, name: header::HeaderName) -> Option<String> {
    let latin1 = |v: &HeaderValue| {
        v.as_bytes()
            .iter()
            .map(|&b| char::from(b))
            .collect::<String>()
    };
    if name == header::HOST {
        return headers.get(name).map(latin1);
    }
    let values: Vec<String> = headers.get_all(name).iter().map(latin1).collect();
    (!values.is_empty()).then(|| values.join(", "))
}

/// `new URL(req.url ?? '/', 'http://127.0.0.1').pathname`, or `None` where Node would throw.
fn pathname(req: &Request) -> Option<String> {
    let base = url::Url::parse("http://127.0.0.1").ok()?;
    let target = req.uri().to_string();
    Some(
        base.join(if target.is_empty() { "/" } else { &target })
            .ok()?
            .path()
            .to_string(),
    )
}

fn forbidden() -> Response {
    let body = r#"{"success":false,"message":"Forbidden origin"}"#;
    (
        StatusCode::FORBIDDEN,
        [(header::CONTENT_TYPE, "application/json")],
        body,
    )
        .into_response()
}

/// The proxy's request handler, as a middleware: `axum::middleware::from_fn_with_state`.
pub async fn guard(State(proxy): State<Arc<LocalProxy>>, mut req: Request, next: Next) -> Response {
    let Some(path) = pathname(&req) else {
        // Node's handler throws on a target `new URL` rejects; nothing is forwarded.
        return StatusCode::BAD_REQUEST.into_response();
    };
    // ADR-026 (stricter than Node): Axum routes on the raw path, so a request is `/api` when either
    // the raw or the normalized path is, and nothing else may carry the proxy's trusted headers.
    let api = |p: &str| p == "/api" || p.starts_with("/api/");
    if !api(&path) && !api(req.uri().path()) {
        let headers = req.headers_mut();
        let trusted: Vec<header::HeaderName> = headers
            .keys()
            .filter(|k| {
                k.as_str() == "x-myday-local-token" || k.as_str().starts_with("x-forwarded-")
            })
            .cloned()
            .collect();
        for name in trusted {
            headers.remove(name);
        }
        return next.run(req).await;
    }
    let origin = node_header(req.headers(), header::ORIGIN);
    if port::is_foreign_origin(origin.as_deref(), &proxy.origin) {
        return forbidden();
    }
    // Node writes the Host bytes back unchanged (latin1 both ways), so copy the raw value.
    let host = req
        .headers()
        .get(header::HOST)
        .cloned()
        .unwrap_or(HeaderValue::from_static(""));
    let peer = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|c| c.0.ip().to_string())
        .unwrap_or_default();
    let text = [
        ("host", format!("127.0.0.1:{}", proxy.port)),
        ("x-myday-local-token", proxy.token.clone()),
        ("x-forwarded-proto", "http".to_string()),
        ("x-forwarded-for", peer),
    ];
    let mut set = vec![("x-forwarded-host", host)];
    for (name, value) in text {
        // Node's `http.request` throws ERR_INVALID_CHAR here and forwards nothing.
        let Ok(value) = HeaderValue::from_str(&value) else {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        };
        set.push((name, value));
    }
    let headers = req.headers_mut();
    for (name, value) in set {
        headers.remove(name);
        headers.insert(name, value);
    }
    next.run(req).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::Router;
    use axum::body::{Body, to_bytes};
    use axum::middleware::from_fn_with_state;
    use tower::ServiceExt;

    /// An upstream that echoes the headers it saw, as the vitest fake upstream records them.
    fn app(proxy: Arc<LocalProxy>) -> Router {
        let echo = |req: Request| async move {
            let seen: serde_json::Map<String, serde_json::Value> = req
                .headers()
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").into()))
                .collect();
            axum::Json(seen)
        };
        Router::new()
            .fallback(echo)
            .layer(from_fn_with_state(proxy, guard))
    }

    async fn send(path: &str, headers: &[(&str, &str)]) -> (StatusCode, String) {
        let proxy = LocalProxy::new(54321, "test-local-token".into());
        assert_eq!(proxy.origin(), ORIGIN);
        let mut req = Request::builder()
            .uri(path)
            .header("host", "127.0.0.1:54321");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        let mut req = req.body(Body::empty()).unwrap();
        req.extensions_mut()
            .insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 50000))));
        let res = app(proxy).oneshot(req).await.unwrap();
        let status = res.status();
        let body = to_bytes(res.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8(body.to_vec()).unwrap())
    }

    const ORIGIN: &str = "http://127.0.0.1:54321";

    #[tokio::test]
    async fn overwrites_spoofed_forwarded_for_and_adds_token() {
        let (status, body) = send(
            "/api/health",
            &[("x-forwarded-for", "1.2.3.4, 5.6.7.8"), ("origin", ORIGIN)],
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let seen: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(seen["x-forwarded-for"], "127.0.0.1");
        assert_eq!(seen["x-myday-local-token"], "test-local-token");
        assert_eq!(seen["x-forwarded-host"], "127.0.0.1:54321");
        assert_eq!(seen["x-forwarded-proto"], "http");
        assert_eq!(seen["host"], ORIGIN.trim_start_matches("http://"));
    }

    #[tokio::test]
    async fn forwarded_host_keeps_raw_bytes() {
        let proxy = LocalProxy::new(54321, "t".into());
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let keep = seen.clone();
        let app = Router::new()
            .fallback(move |req: Request| {
                let keep = keep.clone();
                async move {
                    let v = req.headers()["x-forwarded-host"].as_bytes().to_vec();
                    keep.lock().unwrap().push(v);
                }
            })
            .layer(from_fn_with_state(proxy, guard));
        let host = HeaderValue::from_bytes(b"h\xe9:1").unwrap();
        let req = Request::builder()
            .uri("/api/x")
            .header("host", host)
            .body(Body::empty())
            .unwrap();
        assert_eq!(app.oneshot(req).await.unwrap().status(), StatusCode::OK);
        assert_eq!(seen.lock().unwrap()[0], b"h\xe9:1");
    }

    #[tokio::test]
    async fn rejects_foreign_origin_before_the_api() {
        for path in [
            "/api/users/me",
            "/api",
            "/x/../api/y",
            "http://evil/api/z",
            "/api/../x",
            "/api/%2e%2e/x",
        ] {
            let (status, body) = send(path, &[("origin", "https://evil.example")]).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
            assert_eq!(body, r#"{"success":false,"message":"Forbidden origin"}"#);
        }
        let (status, _) = send("/api/x", &[("origin", ORIGIN), ("origin", ORIGIN)]).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "repeated Origin joins with \", \""
        );
    }

    #[tokio::test]
    async fn allows_missing_or_empty_origin_and_non_api_paths() {
        assert_eq!(send("/api/health", &[]).await.0, StatusCode::OK);
        assert_eq!(
            send("/api/health", &[("origin", "")]).await.0,
            StatusCode::OK
        );
        let spoof = [
            ("origin", "https://evil.example"),
            ("x-myday-local-token", "forged"),
            ("x-forwarded-for", "1.2.3.4"),
            ("x-forwarded-host", "evil"),
        ];
        for path in ["/", "/apix", "/x/api/y"] {
            let (status, body) = send(path, &spoof).await;
            assert_eq!(status, StatusCode::OK, "{path}");
            assert!(!body.contains("x-myday-local-token"), "{path}");
            assert!(!body.contains("x-forwarded-"), "{path}");
        }
    }
}
