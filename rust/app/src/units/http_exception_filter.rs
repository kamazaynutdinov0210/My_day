//! Axum side of `apps/api/src/common/filters/http-exception.filter.ts` (ADR-021).
//!
//! `HttpExceptionFilter.catch` becomes `HttpError`, an `IntoResponse` error type: Rust handlers
//! return it and get the same status and `{ success: false, error }` body. The body is built by
//! the gated port in `rust/http-exception-filter-rs/src/port.rs`, compiled in here as-is.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "returned by Rust handlers once routes are ported off the original"
    )
)]

use axum::body::Body;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use serde_json::{Value, json};
use sha1::{Digest as _, Sha1};

#[path = "../../../http-exception-filter-rs/src/port.rs"]
mod port;

/// `CLIENT_STATUS_MESSAGES` from the original.
fn client_status_message(status: u16) -> &'static str {
    match status {
        400 => "Malformed request body",
        413 => "Request payload too large",
        415 => "Unsupported media type",
        _ => "Request failed",
    }
}

/// What a handler threw, as the filter sees it.
#[derive(Debug, Clone)]
pub enum HttpError {
    /// A Nest `HttpException`: its status and `getResponse()` payload.
    Http { status: StatusCode, payload: Value },
    /// Anything else (an `Error` or other value), as its JSON-visible fields.
    Unknown(Value),
}

impl HttpError {
    pub fn http(status: StatusCode, payload: impl Into<Value>) -> Self {
        Self::Http {
            status,
            payload: payload.into(),
        }
    }

    pub fn unknown(exception: impl Into<Value>) -> Self {
        Self::Unknown(exception.into())
    }
}

/// `HttpExceptionFilter.catch`: the status and body the original sends.
fn status_and_body(error: &HttpError) -> (StatusCode, Value) {
    let (status, payload) = match error {
        HttpError::Http { status, payload } => (*status, payload.clone()),
        HttpError::Unknown(exception) => {
            let mapped = port::client_status_for_unknown_exception(exception.clone())
                .ok()
                .flatten()
                .and_then(|s| {
                    StatusCode::from_u16(s as u16)
                        .ok()
                        .filter(|_| s.fract() == 0.0)
                });
            match mapped {
                Some(status) => (
                    status,
                    json!({ "message": client_status_message(status.as_u16()) }),
                ),
                None => {
                    eprintln!("[Exception] {exception}");
                    (StatusCode::INTERNAL_SERVER_ERROR, Value::Null)
                }
            }
        }
    };
    let body = port::build_error_body(f64::from(status.as_u16()), payload)
        .unwrap_or_else(|_| json!({ "success": false }));
    (status, body)
}

/// Express's default weak ETag for a body: `W/"<len hex>-<sha1 base64, 27 chars>"`.
fn express_etag(body: &[u8]) -> String {
    let hash = base64::engine::general_purpose::STANDARD.encode(Sha1::digest(body));
    format!("W/\"{:x}-{}\"", body.len(), &hash[..27])
}

impl IntoResponse for HttpError {
    fn into_response(self) -> Response {
        let (status, body) = status_and_body(&self);
        let bytes = serde_json::to_vec(&body).unwrap_or_default();
        let etag = express_etag(&bytes);
        let mut response = Response::new(Body::from(bytes));
        *response.status_mut() = status;
        let headers = response.headers_mut();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=utf-8"),
        );
        if let Ok(etag) = HeaderValue::from_str(&etag) {
            headers.insert(header::ETAG, etag);
        }
        response
            .extensions_mut()
            .insert(super::metrics::ErrorResponse);
        response
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_exception_body() {
        let e = HttpError::http(
            StatusCode::BAD_REQUEST,
            json!({ "message": ["a", "b"], "error": "Bad Request", "statusCode": 400 }),
        );
        let (status, body) = status_and_body(&e);
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(
            body,
            json!({ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "a, b" } })
        );
    }

    #[test]
    fn unknown_errors() {
        let (status, body) =
            status_and_body(&HttpError::unknown(json!({ "type": "entity.too.large" })));
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(body["error"]["message"], "Request payload too large");
        assert_eq!(body["error"]["code"], "PAYLOAD_TOO_LARGE");

        let (status, body) = status_and_body(&HttpError::unknown(json!({ "status": 415 })));
        assert_eq!(status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(body["error"]["code"], "INTERNAL_ERROR");

        let (status, body) = status_and_body(&HttpError::unknown(json!("boom")));
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(
            body,
            json!({ "success": false, "error": { "code": "INTERNAL_ERROR", "message": "Internal server error" } })
        );
    }

    #[test]
    fn etag_matches_express() {
        // `require('etag')('{"a":1}', { weak: true })` in Node.
        assert_eq!(
            express_etag(br#"{"a":1}"#),
            r#"W/"7-n4nHQM60bXQYySSnisV5QdXpZSA""#
        );
    }

    #[test]
    fn response_headers() {
        let r = HttpError::http(StatusCode::NOT_FOUND, json!({ "message": "x" })).into_response();
        assert_eq!(r.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            r.headers()[header::CONTENT_TYPE],
            "application/json; charset=utf-8"
        );
        assert!(
            r.headers()[header::ETAG]
                .to_str()
                .unwrap()
                .starts_with("W/\"3c-")
        );
    }
}
