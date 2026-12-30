//! Rust side of `apps/api/src/common/validation.ts`: `flattenValidationErrors` and
//! `validationExceptionFactory`, the VALIDATION_ERROR envelope of API_CONTRACT.md section 1.
//!
//! The logic is the gated port `rust/transforms-validation-rs/src/port.rs`, compiled in here
//! as-is (it also holds `toArray`, which `transforms` uses). In the original, Nest's global
//! `ValidationPipe` (`app.setup.ts`) passes class-validator's `ValidationError` tree to the factory
//! and `HttpExceptionFilter` sends the 400. Here a DTO check builds the same tree as
//! `ValidationNode`s and gets that `HttpError` from `validation_exception`.
//!
//! What the tree must hold so the details come out as in the original:
//! - `constraints` in the order class-validator created the keys (its decorator order); the port
//!   lists them as `Object.values` does, array-index keys (`"0"`, `"1"`) first.
//! - `children` for nested DTOs and arrays (`property` `"0"`, `"1"` ... for array items); the field
//!   is the parent path joined with `.`, and an empty parent adds no dot.
//!
//! Known difference (fresh review, 2026-12-23): the original recurses, so a tree deeper than about
//! 2000-2500 levels throws `RangeError` there (a 500); the port is iterative and gives the 400.
//! Only a self-nesting `@ValidateNested` DTO could reach it; the app's two uses are shallow.
//!
//! `create_tag_dto` builds its 400 itself (`port::exception_payload` of its own gated port), with
//! the same body.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the DTO checks of the wave 2 routes (`app.setup.ts`'s ValidationPipe)"
    )
)]

#[path = "../../../transforms-validation-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated port; its bridge-only scenario code is unused here"
)]
pub mod port;

use super::http_exception_filter::HttpError;
use axum::http::StatusCode;
pub(crate) use port::{Detail, ValidationNode};

/// `flattenValidationErrors(errors, parent)`.
pub(crate) fn flatten_validation_errors(errors: &[ValidationNode], parent: &str) -> Vec<Detail> {
    port::flatten_validation_errors(errors, &port::units(parent))
}

/// `validationExceptionFactory(errors)`: a `BadRequestException` (400) whose response is the
/// VALIDATION_ERROR envelope.
pub(crate) fn validation_exception(errors: &[ValidationNode]) -> HttpError {
    HttpError::http(StatusCode::BAD_REQUEST, port::exception_response(errors))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::response::IntoResponse;
    use serde_json::{Value, json};

    fn node(
        property: &str,
        constraints: &[(&str, &str)],
        children: Vec<ValidationNode>,
    ) -> ValidationNode {
        let pairs = constraints
            .iter()
            .map(|(k, v)| (port::units(k), port::units(v)));
        ValidationNode {
            property: port::units(property),
            constraints: Some(pairs.collect()),
            children,
        }
    }

    #[tokio::test]
    async fn the_400_matches_the_gated_scenario_run() {
        // cases.jsonl: validationExceptionOf of an `items` array whose items failed.
        let errors = [ValidationNode {
            property: port::units("items"),
            constraints: None,
            children: vec![
                node(
                    "0",
                    &[("isCuid", "each value in items must be a CUID")],
                    vec![],
                ),
                node("1", &[], vec![node("name", &[("isString", "m")], vec![])]),
            ],
        }];
        let want = json!({"code": "VALIDATION_ERROR", "message": "Validation failed", "details": [
            {"field": "items.0", "message": "each value in items must be a CUID"},
            {"field": "items.1.name", "message": "m"}]});
        assert_eq!(port::exception_response(&errors), want);
        let response = validation_exception(&errors).into_response();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        let body: Value = serde_json::from_slice(&body).expect("json");
        // HttpExceptionFilter sends the envelope under `error`.
        assert_eq!(body, json!({"success": false, "error": want}));
    }

    #[test]
    fn flatten_keeps_object_values_order() {
        // cases.jsonl: flattenValidationErrorsOf([{property:'a', constraints:{x,'2','1'}}], 'p').
        let errors = [node("a", &[("x", "1"), ("2", "b"), ("1", "a")], vec![])];
        let got: Vec<String> = flatten_validation_errors(&errors, "p")
            .iter()
            .map(|d| {
                format!(
                    "{}={}",
                    String::from_utf16_lossy(&d.field),
                    String::from_utf16_lossy(&d.message)
                )
            })
            .collect();
        assert_eq!(got, ["p.a=a", "p.a=b", "p.a=1"]);
    }
}
