//! `packages/types/src/common.ts`: the API response envelope and shared scalar types.

use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// The literal `success: true` of [`ApiSuccess`]: serializes as `true`, accepts only `true`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct True;

/// The literal `success: false` of [`ApiErrorBody`]: serializes as `false`, accepts only `false`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct False;

macro_rules! literal_bool {
    ($ty:ident, $value:literal) => {
        impl Serialize for $ty {
            fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                s.serialize_bool($value)
            }
        }
        impl<'de> Deserialize<'de> for $ty {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                if bool::deserialize(d)? == $value {
                    Ok($ty)
                } else {
                    Err(serde::de::Error::custom(concat!(
                        "expected `",
                        stringify!($value),
                        "`"
                    )))
                }
            }
        }
    };
}
literal_bool!(True, true);
literal_bool!(False, false);

/// `ApiSuccess<T>`: `{ success: true, data, meta? }`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiSuccess<T> {
    pub success: True,
    pub data: T,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<ApiMeta>,
}

/// `ApiErrorBody`: `{ success: false, error: { code, message, details? } }`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiErrorBody {
    pub success: False,
    pub error: ApiError,
}

/// The `error` object of [`ApiErrorBody`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiError {
    pub code: String,
    pub message: String,
    /// Field-level validation errors, when `code` is `"VALIDATION_ERROR"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<Vec<ApiValidationIssue>>,
}

/// `ApiValidationIssue`: `{ field, message }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApiValidationIssue {
    pub field: String,
    pub message: String,
}

/// `ApiMeta`: `{ pagination?, requestId? }`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiMeta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pagination: Option<PaginationMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
}

/// `PaginationMeta`. The TS fields are `number`; the API only fills them with non-negative
/// integers (`apps/api/src/common/api-response.ts`, ported with its own unit).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaginationMeta {
    pub page: u64,
    pub page_size: u64,
    pub total_items: u64,
    pub total_pages: u64,
}

/// `PaginationParams`: `{ page?, pageSize? }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaginationParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u64>,
}

/// `ApiResponse<T> = ApiSuccess<T> | ApiErrorBody`, told apart by `success`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ApiResponse<T> {
    Success(ApiSuccess<T>),
    Error(ApiErrorBody),
}

/// Every persisted entity's identifier is a cuid string.
pub type EntityId = String;

/// ISO-8601 timestamp string, always UTC on the wire.
pub type IsoDateTime = String;

/// A TS `number` that may be fractional. A whole value prints as `JSON.stringify` prints it: `1`, not
/// `1.0`.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(transparent)]
pub struct JsNumber(pub f64);

impl Serialize for JsNumber {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        // 2^53: every whole number up to here is exact in both `f64` and `i64`.
        if self.0.fract() == 0.0 && self.0.abs() <= 9_007_199_254_740_992.0 {
            s.serialize_i64(self.0 as i64)
        } else {
            s.serialize_f64(self.0)
        }
    }
}

/// `Timestamped`: `{ createdAt, updatedAt }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timestamped {
    pub created_at: IsoDateTime,
    pub updated_at: IsoDateTime,
}

/// `SortDirection = "asc" | "desc"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortDirection {
    Asc,
    Desc,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn envelopes_serialize_like_the_ts_shapes() {
        let ok = ApiSuccess {
            success: True,
            data: json!([1]),
            meta: None,
        };
        assert_eq!(
            serde_json::to_string(&ok).unwrap(),
            r#"{"success":true,"data":[1]}"#
        );
        let page = PaginationMeta {
            page: 1,
            page_size: 20,
            total_items: 0,
            total_pages: 1,
        };
        let meta = ApiMeta {
            pagination: Some(page),
            request_id: Some("r1".into()),
        };
        let listed = ApiSuccess {
            success: True,
            data: json!([]),
            meta: Some(meta),
        };
        assert_eq!(
            serde_json::to_string(&listed).unwrap(),
            r#"{"success":true,"data":[],"meta":{"pagination":{"page":1,"pageSize":20,"totalItems":0,"totalPages":1},"requestId":"r1"}}"#
        );
        let issue = ApiValidationIssue {
            field: "title".into(),
            message: "required".into(),
        };
        let error = ApiError {
            code: "VALIDATION_ERROR".into(),
            message: "Invalid".into(),
            details: Some(vec![issue]),
        };
        let err = ApiErrorBody {
            success: False,
            error,
        };
        assert_eq!(
            to_value(&err).unwrap(),
            json!({"success": false, "error": {"code": "VALIDATION_ERROR", "message": "Invalid", "details": [{"field": "title", "message": "required"}]}})
        );
        let plain = ApiError {
            code: "NOT_FOUND".into(),
            message: "x".into(),
            details: None,
        };
        assert_eq!(
            to_value(&plain).unwrap(),
            json!({"code": "NOT_FOUND", "message": "x"})
        );
    }

    #[test]
    fn response_union_reads_by_success_literal() {
        let ok: ApiResponse<u8> =
            serde_json::from_value(json!({"success": true, "data": 7})).unwrap();
        assert!(matches!(
            ok,
            ApiResponse::Success(ApiSuccess { data: 7, .. })
        ));
        let err: ApiResponse<u8> = serde_json::from_value(
            json!({"success": false, "error": {"code": "C", "message": "m"}}),
        )
        .unwrap();
        assert!(matches!(err, ApiResponse::Error(_)));
        assert!(
            serde_json::from_value::<ApiSuccess<u8>>(json!({"success": false, "data": 7})).is_err()
        );
        assert!(
            serde_json::from_value::<ApiErrorBody>(
                json!({"success": true, "error": {"code": "C", "message": "m"}})
            )
            .is_err()
        );
    }

    #[test]
    fn small_types_use_ts_field_names() {
        let id: EntityId = "clh000000000000000000101".into();
        assert_eq!(to_value(&id).unwrap(), json!("clh000000000000000000101"));
        let t = Timestamped {
            created_at: "a".into(),
            updated_at: "b".into(),
        };
        assert_eq!(
            to_value(&t).unwrap(),
            json!({"createdAt": "a", "updatedAt": "b"})
        );
        assert_eq!(to_value(PaginationParams::default()).unwrap(), json!({}));
        let p: PaginationParams = serde_json::from_value(json!({"pageSize": 5})).unwrap();
        assert_eq!(
            p,
            PaginationParams {
                page: None,
                page_size: Some(5)
            }
        );
        assert_eq!(to_value(SortDirection::Asc).unwrap(), json!("asc"));
        assert!(serde_json::from_value::<SortDirection>(json!("ASC")).is_err());
    }
}
