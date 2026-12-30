//! The Rust port of `apps/api/src/tags/dto/create-tag.dto.bridge.ts`: Nest's global
//! `ValidationPipe` (`app.setup.ts`: whitelist, forbidNonWhitelisted, transform) on
//! `CreateTagDto`, then `HttpExceptionFilter` for the 400 it throws.
//!
//! What the pipe does to a body, in the order the original does it:
//! - `undefined`/`null` becomes `{}`; a primitive is validated as a stand-in with no properties.
//! - `stripProtoKeys` deletes `__proto__`, `prototype` and `constructor`; class-transformer then
//!   skips every key whose value on a new `CreateTagDto` is a function (`Object.prototype`'s
//!   methods). Those keys are dropped silently.
//! - class-validator's whitelist reports every other key but `name` and `color`, in
//!   `Object.keys` order (array indexes ascending first); for an array that is its indexes.
//! - Then `name` (`MaxLength(40)`, `MinLength(1)`, `IsString`, decorators run bottom-up) and
//!   `color` (skipped when `null` or `undefined`, else `MaxLength(20)`, `IsString`).
//! - Lengths are validator.js `isLength`: UTF-16 units, minus surrogate pairs, minus each
//!   U+FE0E/U+FE0F that follows a unit that is neither.

#![forbid(unsafe_code)]

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::js;

/// `@MaxLength` / `@MinLength` constraints from `create-tag.dto.ts`.
const NAME_MAX: usize = 40;
const NAME_MIN: usize = 1;
const COLOR_MAX: usize = 20;

/// Keys the pipe drops before the whitelist sees them (see the module comment).
const DROPPED_KEYS: [&str; 13] = [
    "__proto__",
    "prototype",
    "constructor",
    "__defineGetter__",
    "__defineSetter__",
    "hasOwnProperty",
    "__lookupGetter__",
    "__lookupSetter__",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toString", // recorded-literal: a method of V8's Object.prototype
    "valueOf",
    "toLocaleString",
];

/// The one-key marker objects of rust-anything's bridge (`index.cjs`).
const MARKERS: [&str; 11] = [
    "$undefined",
    "$utf16",
    "$num",
    "$bigint",
    "$date",
    "$regexp",
    "$bytes",
    "$buffer",
    "$map",
    "$set",
    "$object",
];

/// How a value is written: with the bridge's markers, or as a body serde_json parsed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    Markers,
    Plain,
}

/// One `{ field, message }` of the `VALIDATION_ERROR` details (`common/validation.ts`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Detail {
    pub field: String,
    pub message: String,
}

/// A body that passed: `name` is a string, `color` is absent, `undefined`, `null` or a string.
#[derive(Clone, Copy, Debug)]
pub struct Valid<'a> {
    pub name: &'a Value,
    pub color: Option<&'a Value>,
}

/// A property value as class-validator's checks see it.
enum Prop {
    Undefined,
    Null,
    Str(Vec<u16>),
    Other,
}

/// The value the pipe validates.
enum Body<'a> {
    Object(&'a Map<String, Value>),
    /// A `Map` (bridge only): class-transformer copies its keys as strings, never its values,
    /// and `stripProtoKeys` leaves a `prototype` key (not an own property of the map).
    MapKeys(Vec<String>),
    /// An array, a `Set` or a `Uint8Array` (bridge only): its indexes become keys.
    Array(usize),
    /// `{}` (from `undefined`/`null`) or the stand-in of a primitive: no keys, no properties.
    Empty,
}

fn marker(value: &Value, encoding: Encoding) -> Option<(&str, &Value)> {
    match value {
        Value::Object(o) if encoding == Encoding::Markers && o.len() == 1 => o
            .iter()
            .next()
            .filter(|(k, _)| MARKERS.contains(&k.as_str()))
            .map(|(k, v)| (k.as_str(), v)),
        _ => None,
    }
}

fn prop(value: Option<&Value>, encoding: Encoding) -> Prop {
    let Some(value) = value else {
        return Prop::Undefined;
    };
    match (value, marker(value, encoding)) {
        (_, Some(("$undefined", _))) => Prop::Undefined,
        (_, Some(("$utf16", _))) => js::string_units(value).map_or(Prop::Other, Prop::Str),
        (Value::Null, _) => Prop::Null,
        (Value::String(s), _) => Prop::Str(s.encode_utf16().collect()),
        _ => Prop::Other,
    }
}

fn body(value: Option<&Value>, encoding: Encoding) -> Body<'_> {
    let Some(value) = value else {
        return Body::Empty;
    };
    match (value, marker(value, encoding)) {
        (_, Some(("$object", Value::Object(inner)))) => Body::Object(inner),
        (_, Some(("$set" | "$bytes", Value::Array(items)))) => Body::Array(items.len()),
        (_, Some(("$map", Value::Array(entries)))) => Body::MapKeys(
            entries
                .iter()
                .filter_map(|e| map_key(e.get(0)?, encoding))
                .collect(),
        ),
        // `undefined`, and other values no body parser makes (numbers, dates, buffers).
        (_, Some(_)) => Body::Empty,
        (Value::Object(o), None) => Body::Object(o),
        (Value::Array(items), None) => Body::Array(items.len()),
        _ => Body::Empty,
    }
}

/// `String(key)` of a scalar `Map` key; other keys are left out (not recorded).
fn map_key(key: &Value, encoding: Encoding) -> Option<String> {
    match (key, marker(key, encoding)) {
        (_, Some(("$undefined", _))) => Some("undefined".into()),
        // A NaN key is left out, as the original leaves it.
        (_, Some(("$num", _))) | (Value::Number(_), None) => js::as_number(key)
            .filter(|n| !n.is_nan())
            .map(js::number_to_string),
        (_, Some(("$utf16", _))) => js::string_units(key).map(|u| String::from_utf16_lossy(&u)),
        (Value::String(s), None) => Some(s.clone()),
        (Value::Bool(b), None) => Some(b.to_string()),
        (Value::Null, None) => Some("null".into()),
        _ => None,
    }
}

/// class-validator's whitelist errors for the keys the pipe kept, in `Object.keys` order.
fn whitelist<'k>(keys: impl Iterator<Item = &'k str>, dropped: &[&str], out: &mut Vec<Detail>) {
    // Map keys can repeat once stringified (`1` and `"1"`): the first place is kept.
    let mut seen = HashSet::new();
    let kept = keys.filter(|k| !matches!(*k, "name" | "color") && !dropped.contains(k));
    let (mut indexes, named): (Vec<&str>, Vec<&str>) = kept
        .filter(|k| seen.insert(*k))
        .partition(|k| array_index(k).is_some());
    indexes.sort_by_cached_key(|k| array_index(k));
    out.extend(indexes.into_iter().chain(named).map(|key| Detail {
        field: key.to_string(),
        message: format!("property {key} should not exist"),
    }));
}

/// V8 orders an object's array-index keys (canonical integers up to 2^32 - 2) first, ascending.
fn array_index(key: &str) -> Option<u32> {
    let canonical = key == "0" || (!key.starts_with('0') && !key.is_empty() && key.len() <= 10);
    if !canonical || !key.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    key.parse::<u64>()
        .ok()
        .filter(|&n| n <= 4_294_967_294)
        .and_then(|n| u32::try_from(n).ok())
}

/// Matches of a two-unit regex with the `g` flag: non-overlapping, scanning left to right.
fn count_pairs(units: &[u16], matches: impl Fn(u16, u16) -> bool) -> usize {
    let (mut i, mut count) = (0, 0);
    while i + 1 < units.len() {
        if matches(units[i], units[i + 1]) {
            count += 1;
            i += 2;
        } else {
            i += 1;
        }
    }
    count
}

/// validator.js 13.15 `isLength`'s `len`.
fn js_length(units: &[u16]) -> usize {
    let is_vs = |u: u16| u == 0xFE0E || u == 0xFE0F; // recorded-literal: validator.js isLength's /[\uFE0F\uFE0E]/
    let presentation = count_pairs(units, |a, b| !is_vs(a) && is_vs(b));
    let surrogates = count_pairs(units, |a, b| {
        (0xD800..=0xDBFF).contains(&a) && (0xDC00..=0xDFFF).contains(&b)
    });
    units.len() - presentation - surrogates
}

fn length(value: &Prop) -> Option<usize> {
    match value {
        Prop::Str(units) => Some(js_length(units)),
        _ => None,
    }
}

/// class-validator's default messages for `MaxLength`, `MinLength` and `IsString`.
fn check(property: &str, value: &Prop, min: Option<usize>, max: usize, out: &mut Vec<Detail>) {
    let mut fail = |message: String| {
        out.push(Detail {
            field: property.to_string(),
            message,
        });
    };
    if !length(value).is_some_and(|n| n <= max) {
        fail(format!(
            "{property} must be shorter than or equal to {max} characters"
        ));
    }
    if let Some(min) = min.filter(|&min| !length(value).is_some_and(|n| n >= min)) {
        fail(format!(
            "{property} must be longer than or equal to {min} characters"
        ));
    }
    if !matches!(value, Prop::Str(_)) {
        fail(format!("{property} must be a string"));
    }
}

/// `ValidationPipe.transform` on a `CreateTagDto` body: the DTO's fields, or the details of
/// the `VALIDATION_ERROR` it throws. `None` is a request without a body (`undefined`).
pub(crate) fn validate(
    value: Option<&Value>,
    encoding: Encoding,
) -> Result<Valid<'_>, Vec<Detail>> {
    let mut details = Vec::new();
    let mut object = None;
    match body(value, encoding) {
        Body::Object(o) => {
            whitelist(o.keys().map(String::as_str), &DROPPED_KEYS, &mut details);
            object = Some(o);
        }
        Body::MapKeys(keys) => {
            let dropped: Vec<&str> = DROPPED_KEYS
                .into_iter()
                .filter(|k| *k != "prototype")
                .collect();
            whitelist(keys.iter().map(String::as_str), &dropped, &mut details);
        }
        Body::Array(len) => {
            let keys: Vec<String> = (0..len).map(|i| i.to_string()).collect();
            whitelist(keys.iter().map(String::as_str), &[], &mut details);
        }
        Body::Empty => {}
    }
    let name = object.and_then(|o| o.get("name"));
    let color = object.and_then(|o| o.get("color"));
    check(
        "name",
        &prop(name, encoding),
        Some(NAME_MIN),
        NAME_MAX,
        &mut details,
    );
    let color_prop = prop(color, encoding);
    if !matches!(color_prop, Prop::Undefined | Prop::Null) {
        check("color", &color_prop, None, COLOR_MAX, &mut details);
    }
    match name {
        Some(name) if details.is_empty() => Ok(Valid { name, color }),
        _ => Err(details),
    }
}

/// `validationExceptionFactory`'s `BadRequestException` response (`common/validation.ts`).
pub(crate) fn exception_payload(details: &[Detail]) -> Value {
    let details: Vec<Value> = details
        .iter()
        .map(|d| json!({ "field": d.field, "message": d.message }))
        .collect();
    json!({ "code": "VALIDATION_ERROR", "message": "Validation failed", "details": details })
}

/// `ValidationPipe.stripProtoKeys`: deletes `__proto__`, `prototype` and `constructor` from
/// every plain object in the body, in place (the body the request keeps). Dates, maps, sets
/// and bytes are left as they are.
pub(crate) fn strip_proto_keys(value: &mut Value, encoding: Encoding) {
    // A loop, not recursion: a body nested thousands of levels deep must not overflow the stack.
    let mut pending = vec![value];
    while let Some(value) = pending.pop() {
        let is_wrapper = match marker(value, encoding) {
            Some(("$object", Value::Object(_))) => true,
            Some(_) => continue,
            None => false,
        };
        let object = match value {
            Value::Array(items) => {
                pending.extend(items.iter_mut());
                continue;
            }
            Value::Object(_) if is_wrapper => match value.get_mut("$object") {
                Some(inner @ Value::Object(_)) => inner,
                _ => continue,
            },
            Value::Object(_) => value,
            _ => continue,
        };
        if let Value::Object(o) = object {
            for key in ["__proto__", "prototype", "constructor"] {
                o.shift_remove(key);
            }
        }
        // An object left with one marker-shaped key crosses back escaped, as `index.cjs` does.
        let object = if !is_wrapper && marker(object, encoding).is_some() {
            // Not `json!`, which copies an interpolated value recursively.
            let inner = object.take();
            *object = Value::Object(Map::from_iter([("$object".to_string(), inner)]));
            object.get_mut("$object")
        } else {
            Some(object)
        };
        if let Some(Value::Object(o)) = object {
            pending.extend(o.values_mut());
        }
    }
}

/// Port of `validateCreateTagBody` (`apps/api/src/tags/dto/create-tag.dto.bridge.ts:29`).
pub async fn validate_create_tag_body(
    body: &mut serde_json::Value,
) -> Result<serde_json::Value, String> {
    if matches!(marker(body, Encoding::Markers), Some(("$bigint", _))) {
        // The pipe's `entity.constructor = metatype` on a bigint throws a TypeError, which
        // `HttpExceptionFilter` sends as a 500 (`buildErrorBody(500, undefined)`).
        return Ok(json!({
            "ok": false,
            "status": 500,
            "body": { "success": false, "error": { "code": "INTERNAL_ERROR", "message": "Internal server error" } },
        }));
    }
    strip_proto_keys(body, Encoding::Markers);
    let value = (!js::is_undefined(body)).then_some(&*body);
    Ok(match validate(value, Encoding::Markers) {
        Ok(dto) => json!({
            "ok": true,
            "dto": { "name": dto.name, "color": dto.color.cloned().unwrap_or_else(js::undefined) },
        }),
        // `HttpExceptionFilter`: `buildErrorBody(400, payload)` keeps code, message, details.
        Err(details) => json!({
            "ok": false,
            "status": 400,
            "body": { "success": false, "error": exception_payload(&details) },
        }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }

    fn fields(body: Value) -> Vec<String> {
        validate(Some(&body), Encoding::Plain)
            .err()
            .unwrap_or_default()
            .into_iter()
            .map(|d| format!("{}: {}", d.field, d.message))
            .collect()
    }

    #[test]
    fn is_length_counts_like_validator_js() {
        assert_eq!(js_length(&units("abc")), 3);
        assert_eq!(js_length(&units("\u{1F600}")), 1);
        assert_eq!(js_length(&units("\u{2764}\u{FE0F}")), 1);
        // A selector after a selector, or at the start, still counts.
        assert_eq!(js_length(&units("\u{FE0F}")), 1);
        assert_eq!(js_length(&units("\u{FE0F}\u{FE0F}")), 2);
        assert_eq!(js_length(&units("a\u{FE0E}\u{FE0F}")), 2);
        // The selector after an emoji pairs with its low surrogate, and the pair still counts.
        assert_eq!(js_length(&units("\u{1F600}\u{FE0F}")), 1);
        // A lone high surrogate before a selector.
        assert_eq!(js_length(&[0xD83D, 0xFE0F]), 1);
    }

    #[test]
    fn array_indexes_are_v8s() {
        assert_eq!(array_index("0"), Some(0));
        assert_eq!(array_index("4294967294"), Some(4_294_967_294));
        for key in [
            "",
            "01",
            "-1",
            "1.5",
            "4294967295",
            "99999999999",
            "1e3",
            " 1",
        ] {
            assert_eq!(array_index(key), None, "{key}");
        }
    }

    #[test]
    fn whitelist_order_and_dropped_keys() {
        let body: Value =
            serde_json::from_str(r#"{"b":1,"10":1,"name":"x","2":1,"toString":1,"prototype":1}"#)
                .unwrap_or_default();
        assert_eq!(
            fields(body),
            [
                "2: property 2 should not exist",
                "10: property 10 should not exist",
                "b: property b should not exist"
            ]
        );
    }

    #[test]
    fn plain_bodies_have_no_markers() {
        // From a real request, `{"$undefined": true}` is an object with an extra key.
        let errors = fields(json!({ "name": "x", "$undefined": true }));
        assert_eq!(errors, ["$undefined: property $undefined should not exist"]);
        let errors = fields(json!({ "name": { "$undefined": true } }));
        assert_eq!(errors.len(), 3);
    }

    #[test]
    fn valid_bodies() {
        let body = json!({ "name": "Work", "color": null });
        let dto = validate(Some(&body), Encoding::Plain).ok();
        assert_eq!(
            dto.map(|d| (d.name.clone(), d.color.cloned())),
            Some((json!("Work"), Some(Value::Null)))
        );
        assert!(validate(None, Encoding::Plain).is_err());
    }

    #[test]
    fn deep_bodies_do_not_overflow_the_stack() {
        let depth = 50_000;
        let mut value = json!({ "constructor": 1, "c": 0 });
        // Not `json!`, which copies an interpolated value recursively.
        let object = |pairs: Vec<(&str, Value)>| {
            Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
        };
        for _ in 0..depth {
            value = Value::Array(vec![object(vec![("constructor", json!(1)), ("c", value)])]);
        }
        let mut body = object(vec![("name", json!("x")), ("a", value)]);
        strip_proto_keys(&mut body, Encoding::Markers);
        let mut inner = &body["a"];
        while let Some(next) = inner.get(0).and_then(|o| o.get("c")) {
            assert!(inner[0].get("constructor").is_none());
            inner = next;
        }
        assert_eq!(inner, &json!({ "c": 0 }));
        let details = validate(Some(&body), Encoding::Markers).err();
        assert_eq!(details.map(|d| d.len()), Some(1));
        // serde_json clones and drops a `Value` recursively: leak this one instead of overflowing the stack.
        std::mem::forget(body);
    }
}
