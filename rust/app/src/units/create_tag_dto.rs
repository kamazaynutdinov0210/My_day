//! Axum side of `apps/api/src/tags/dto/create-tag.dto.ts` (the body of `POST /api/tags`).
//!
//! In the original the DTO has no code of its own: Nest's global `ValidationPipe`
//! (`app.setup.ts`: whitelist, forbidNonWhitelisted, transform) validates the parsed body against
//! its class-validator decorators and throws `validationExceptionFactory`'s 400, which
//! `HttpExceptionFilter` sends. Here `validate` takes the body the JSON parser produced and returns
//! the DTO or that `HttpError`. The checks are the gated port in
//! `rust/create-tag-dto-rs/src/port.rs`, compiled in here as-is; the 400 body is built by the
//! gated filter port (`http_exception_filter`).
//!
//! Body parsing itself is `app.setup.ts`'s (wave 2), not this unit's. What that parser must do so
//! that `validate` sees what the pipe saw (fresh review, 2026-12-22, checked against Node):
//! - Express's strict JSON parser refuses a top-level `null`, string or number with a 400
//!   `Malformed request body` (no details) before the pipe runs; `validate` would give the three
//!   `name` errors for them. A request with no body, an empty JSON body, or a content type no
//!   parser takes (`text/plain`, none) reaches the pipe as `undefined`: pass `None`.
//! - Node accepts what serde_json refuses: numbers beyond f64 (`1e400` is `Infinity`), a UTF-8
//!   BOM, invalid UTF-8 (replaced with U+FFFD), lone surrogate escapes in values or keys,
//!   `charset=utf-16le` bodies, and any nesting depth (serde stops at 128 by default). From about
//!   2000 levels Node's own recursion in `stripProtoKeys` overflows and the filter sends a 500.
//! - urlencoded bodies need qs's rules (`allowPrototypes`, depth 32 with `strictDepth`,
//!   `arrayLimit`); the qs shapes the review tried give the same result as JSON.
//!
//! The pipe also deletes `__proto__`, `prototype` and `constructor` from `req.body` in place, at
//! every level; `validate` leaves the body as it is, so nothing should read the raw body after it.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by the POST /api/tags handler once `tags` is ported (wave 7)"
    )
)]

use axum::http::StatusCode;
use serde_json::Value;

use super::http_exception_filter::HttpError;

#[path = "../../../create-tag-dto-rs/src/js.rs"]
#[allow(dead_code, reason = "generated helpers; the port uses a few of them")]
mod js;
#[path = "../../../create-tag-dto-rs/src/port.rs"]
#[expect(
    dead_code,
    reason = "the bridge export and `stripProtoKeys` serve the napi crate; a handler only reads the DTO"
)]
mod port;

/// `CreateTagDto` after the pipe. `color` is `None` when the body had none, `undefined` or
/// `null`: `TagsService.create` stores `dto.color?.trim() || null` for all three.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CreateTagDto {
    pub name: String,
    pub color: Option<String>,
}

/// `ValidationPipe.transform` for `@Body() dto: CreateTagDto`. `None` is a request without a
/// body (`req.body` is `undefined`), which the pipe validates as `{}`.
pub fn validate(body: Option<&Value>) -> Result<CreateTagDto, HttpError> {
    match port::validate(body, port::Encoding::Plain) {
        Ok(dto) => Ok(CreateTagDto {
            // INFALLIBLE: the port accepts only a string `name` and a string or null `color`.
            name: dto.name.as_str().unwrap_or_default().to_string(),
            color: dto.color.and_then(Value::as_str).map(str::to_string),
        }),
        Err(details) => Err(HttpError::http(
            StatusCode::BAD_REQUEST,
            port::exception_payload(&details),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::response::IntoResponse;
    use serde_json::json;

    fn parse(text: &str) -> Value {
        serde_json::from_str(text).unwrap_or(Value::Null)
    }

    async fn response(body: Option<&Value>) -> (StatusCode, Value) {
        let error = validate(body).err().map(IntoResponse::into_response);
        let Some(res) = error else {
            return (StatusCode::OK, Value::Null);
        };
        let status = res.status();
        let bytes = to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap_or_default();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    fn details(body: &Value) -> Vec<String> {
        body["error"]["details"]
            .as_array()
            .map(|d| {
                d.iter()
                    .map(|d| format!("{}|{}", d["field"], d["message"]))
                    .collect()
            })
            .unwrap_or_default()
    }

    #[test]
    fn valid_bodies() {
        let dto = validate(Some(&json!({ "name": "Work", "color": "#fff" })));
        assert_eq!(
            dto.ok(),
            Some(CreateTagDto {
                name: "Work".into(),
                color: Some("#fff".into())
            })
        );
        for body in [
            json!({ "name": " x ", "color": null }),
            json!({ "name": " x " }),
        ] {
            assert_eq!(validate(Some(&body)).ok().map(|d| d.color), Some(None));
        }
        // Proto-ish keys and Object.prototype method names are dropped, not refused.
        let body = parse(
            r#"{"__proto__":{"a":1},"name":"ok","constructor":1,"prototype":2,"toString":3}"#,
        );
        assert_eq!(
            validate(Some(&body)).ok().map(|d| d.name),
            Some("ok".into())
        );
        // 40 emoji and a variation selector after each heart are within the 40 limit.
        let body =
            json!({ "name": "\u{1F600}".repeat(40), "color": "\u{2764}\u{FE0F}".repeat(20) });
        assert!(validate(Some(&body)).is_ok());
    }

    #[tokio::test]
    async fn the_400_is_the_filters_envelope() {
        let (status, body) = response(Some(&json!({ "name": "", "color": 5, "extra": 1 }))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(
            body,
            json!({ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Validation failed", "details": [
                { "field": "extra", "message": "property extra should not exist" },
                { "field": "name", "message": "name must be longer than or equal to 1 characters" },
                { "field": "color", "message": "color must be shorter than or equal to 20 characters" },
                { "field": "color", "message": "color must be a string" },
            ] } })
        );
    }

    #[tokio::test]
    async fn raw_bodies_keep_v8_key_order_and_no_markers() {
        // Keys as a client sent them: V8's JSON.parse puts array indexes first, ascending.
        let (_, body) = response(Some(&parse(r#"{"b":1,"10":1,"name":"x","2":1,"01":1}"#))).await;
        assert_eq!(
            details(&body),
            [
                r#""2"|"property 2 should not exist""#,
                r#""10"|"property 10 should not exist""#,
                r#""b"|"property b should not exist""#,
                r#""01"|"property 01 should not exist""#,
            ]
        );
        // A repeated key keeps its first place and its last value, as JSON.parse does.
        let (status, _) = response(Some(&parse(r#"{"name":5,"name":"ok"}"#))).await;
        assert_eq!(status, StatusCode::OK);
        // Marker-shaped objects are plain objects in a real request.
        let (_, body) = response(Some(&json!({ "name": "x", "$undefined": true }))).await;
        assert_eq!(
            details(&body),
            [r#""$undefined"|"property $undefined should not exist""#]
        );
        let (_, body) = response(Some(&json!({ "name": { "$utf16": [97] } }))).await;
        assert_eq!(details(&body).len(), 3);
    }

    #[tokio::test]
    async fn bodies_that_are_not_objects() {
        // The pipe's answer; over HTTP the strict JSON parser refuses top-level primitives first.
        let name_errors = 3;
        for body in [
            None,
            Some(json!(null)),
            Some(json!("Tag")),
            Some(json!(7)),
            Some(json!({})),
        ] {
            let (status, out) = response(body.as_ref()).await;
            assert_eq!(status, StatusCode::BAD_REQUEST);
            assert_eq!(details(&out).len(), name_errors, "{body:?}");
        }
        let (_, out) = response(Some(&json!(["a", { "name": "x" }]))).await;
        assert_eq!(
            &details(&out)[..2],
            [
                r#""0"|"property 0 should not exist""#,
                r#""1"|"property 1 should not exist""#,
            ]
        );
    }
}
