//! The Rust port of `apps/api/src/common/transforms.ts` (`toArray`) and
//! `apps/api/src/common/validation.ts` (`flattenValidationErrors`, `validationExceptionFactory`),
//! through the bridge shim `apps/api/src/common/transforms-validation.bridge.ts`.
//!
//! JS object key order matters twice: a value `toArray` returns is a JS object, and
//! `Object.values(constraints)` lists messages in V8's own-key order. That order is the array-index
//! keys (`"0"` .. `"4294967294"`) ascending, then the other keys in creation order. Strings are UTF-16
//! code units, as in JS.

#![forbid(unsafe_code)]

use crate::js;
use serde_json::{Value, json};

const INVALID: &str = "TypeError: invalid scenario";

pub(crate) fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// The index of an array-index key: a canonical decimal below 2^32 - 1.
fn array_index(key: &[u16]) -> Option<u32> {
    let text = String::from_utf16(key).ok()?;
    let canonical =
        text.bytes().all(|b| b.is_ascii_digit()) && (text == "0" || !text.starts_with('0'));
    text.parse().ok().filter(|&i| canonical && i < u32::MAX)
}

/// `items` (key, value) in V8's own-key order: array indexes ascending, then creation order.
fn v8_order<K: AsRef<[u16]>, V>(items: &[(K, V)]) -> Vec<&(K, V)> {
    let mut ordered: Vec<&(K, V)> = items.iter().collect();
    // A stable sort: the named keys keep their creation order after the indexes.
    ordered.sort_by_key(|item| array_index(item.0.as_ref()).map_or((1, 0), |i| (0, i)));
    ordered
}

/// A bridge value as JS holds it: every object's keys in V8's order.
fn js_object_order(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(js_object_order).collect()),
        Value::Object(map) => {
            let keyed: Vec<(Vec<u16>, (&String, &Value))> =
                map.iter().map(|(k, v)| (units(k), (k, v))).collect();
            let ordered = v8_order(&keyed).into_iter();
            Value::Object(
                ordered
                    .map(|(_, (k, v))| ((*k).clone(), js_object_order(v)))
                    .collect(),
            )
        }
        other => other.clone(),
    }
}

/// `toArray({ value })`: nothing for `undefined`, `null` and `''`; an array as it is; else `[value]`.
pub(crate) fn to_array_value(value: &Value) -> Value {
    let empty = js::string_units(value).is_some_and(|u| u.is_empty());
    if value.is_null() || js::is_undefined(value) || empty {
        return js::undefined();
    }
    match js_object_order(value) {
        array @ Value::Array(_) => array,
        other => Value::Array(vec![other]),
    }
}

// ---------- validation ----------

/// A `constraints` object: (key, message) in creation order.
pub(crate) type Constraints = Vec<(Vec<u16>, Vec<u16>)>;

/// A class-validator `ValidationError`, as far as `flattenValidationErrors` reads it.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct ValidationNode {
    pub(crate) property: Vec<u16>,
    /// `constraints` in creation order (`None`: `undefined` or `null`).
    pub(crate) constraints: Option<Constraints>,
    pub(crate) children: Vec<ValidationNode>,
}

impl Drop for ValidationNode {
    /// Frees children with a loop, so a deep tree cannot overflow the stack.
    fn drop(&mut self) {
        let mut stack = std::mem::take(&mut self.children);
        while let Some(mut node) = stack.pop() {
            stack.append(&mut node.children);
        }
    }
}

/// One `{ field, message }` of the VALIDATION_ERROR envelope.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Detail {
    pub(crate) field: Vec<u16>,
    pub(crate) message: Vec<u16>,
}

/// `flattenValidationErrors(errors, parent)`: each error's own messages (in `Object.values`
/// order), then its children's, depth first. Iterative, so any depth works.
pub(crate) fn flatten_validation_errors(errors: &[ValidationNode], parent: &[u16]) -> Vec<Detail> {
    let mut out = Vec::new();
    // Each frame: the remaining siblings and the parent field they hang under.
    let mut stack: Vec<(std::slice::Iter<'_, ValidationNode>, Vec<u16>)> =
        vec![(errors.iter(), parent.to_vec())];
    while let Some((siblings, parent)) = stack.last_mut() {
        let Some(error) = siblings.next() else {
            stack.pop();
            continue;
        };
        let field = if parent.is_empty() {
            error.property.clone()
        } else {
            [&parent[..], &units("."), &error.property].concat()
        };
        for (_, message) in v8_order(error.constraints.as_deref().unwrap_or_default()) {
            out.push(Detail {
                field: field.clone(),
                message: message.clone(),
            });
        }
        stack.push((error.children.iter(), field));
    }
    out
}

fn details_value(details: &[Detail]) -> Value {
    let item = |d: &Detail| json!({"field": js::utf16_string(&d.field), "message": js::utf16_string(&d.message)});
    Value::Array(details.iter().map(item).collect())
}

/// `validationExceptionFactory(errors).getResponse()`: the VALIDATION_ERROR envelope.
pub(crate) fn exception_response(errors: &[ValidationNode]) -> Value {
    let details = details_value(&flatten_validation_errors(errors, &[]));
    json!({"code": "VALIDATION_ERROR", "message": "Validation failed", "details": details})
}

// ---------- the bridge ----------

/// The shim's `errorsOf`: an array of `{ property, constraints?, children? }`, as JS values.
fn nodes_of(value: &Value) -> Result<Vec<ValidationNode>, String> {
    let Value::Array(items) = value else {
        return Err(INVALID.into());
    };
    let known = ["property", "constraints", "children"];
    let mut nodes = Vec::new();
    for item in items {
        // A one-key `$` object is a bridge marker (a Date, a Map...): it has none of these keys.
        let Some(fields) = item
            .as_object()
            .filter(|m| m.keys().all(|k| known.contains(&k.as_str())))
        else {
            return Err(INVALID.into());
        };
        let property = fields
            .get("property")
            .and_then(js::string_units)
            .ok_or(INVALID)?;
        let absent = |v: Option<&Value>| v.is_none_or(|v| v.is_null() || js::is_undefined(v));
        let constraints = match fields.get("constraints") {
            c if absent(c) => None,
            c => Some(constraints_of(c.unwrap_or(&Value::Null))?),
        };
        let children = match fields.get("children") {
            c if absent(c) => Vec::new(),
            c => nodes_of(c.unwrap_or(&Value::Null))?,
        };
        nodes.push(ValidationNode {
            property,
            constraints,
            children,
        });
    }
    Ok(nodes)
}

/// A `constraints` object's own entries; every value must be a string (`Object.values`). A Date,
/// Map or Set has none; a typed array's entries are its numbers.
fn constraints_of(value: &Value) -> Result<Constraints, String> {
    let Some(map) = value.as_object() else {
        return Err(INVALID.into());
    };
    let entries = match map.iter().next() {
        Some((k, inner)) if map.len() == 1 && k.starts_with('$') => match (k.as_str(), inner) {
            ("$object", Value::Object(m)) => m,
            ("$date" | "$map" | "$set", _) => return Ok(Vec::new()),
            ("$bytes" | "$buffer", Value::Array(a)) if a.is_empty() => return Ok(Vec::new()),
            ("$typed", t) if t["values"].as_array().is_some_and(Vec::is_empty) => {
                return Ok(Vec::new());
            }
            // Primitives and non-empty typed arrays; any other `$` key is a plain object.
            // A RegExp's own `lastIndex` is not enumerable.
            ("$regexp", _) => return Ok(Vec::new()),
            ("$num" | "$bigint" | "$utf16" | "$bytes" | "$buffer" | "$typed", _) => {
                return Err(INVALID.into());
            }
            _ => map,
        },
        _ => map,
    };
    let message = |v: &Value| js::string_units(v).ok_or_else(|| INVALID.to_string());
    entries
        .iter()
        .map(|(k, v)| Ok((units(k), message(v)?)))
        .collect()
}

/// Port of `toArray`.
pub fn to_array(value: serde_json::Value) -> Result<serde_json::Value, String> {
    Ok(to_array_value(&value))
}

/// Port of `flattenValidationErrorsOf`.
pub fn flatten_validation_errors_of(
    errors: serde_json::Value,
    parent: serde_json::Value,
) -> Result<serde_json::Value, String> {
    // The shim takes a string, or `undefined` for the default `''`.
    let parent = match js::is_undefined(&parent) {
        true => Vec::new(),
        false => js::string_units(&parent).ok_or(INVALID)?,
    };
    Ok(details_value(&flatten_validation_errors(
        &nodes_of(&errors)?,
        &parent,
    )))
}

/// Port of `validationExceptionOf`.
pub fn validation_exception_of(errors: serde_json::Value) -> Result<serde_json::Value, String> {
    let response = exception_response(&nodes_of(&errors)?);
    let name = "BadRequestException";
    Ok(json!({"status": 400, "response": response, "message": "Validation failed", "name": name}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(
        property: &str,
        constraints: &[(&str, &str)],
        children: Vec<ValidationNode>,
    ) -> ValidationNode {
        let pairs = constraints
            .iter()
            .map(|(k, v)| (units(k), units(v)))
            .collect();
        ValidationNode {
            property: units(property),
            constraints: Some(pairs),
            children,
        }
    }

    #[test]
    fn flatten_is_depth_first_in_v8_key_order() {
        let errors = vec![
            node(
                "a",
                &[("x", "1"), ("1", "2"), ("0", "3"), ("01", "4")],
                vec![node("b", &[("y", "5")], vec![])],
            ),
            node("c", &[("z", "6")], vec![]),
        ];
        let text =
            |d: &Detail| String::from_utf16_lossy(&[&d.field[..], &[0x3D], &d.message].concat());
        let got: Vec<String> = flatten_validation_errors(&errors, &units("p"))
            .iter()
            .map(text)
            .collect();
        assert_eq!(got.join(","), "p.a=3,p.a=2,p.a=1,p.a=4,p.a.b=5,p.c=6");
        let mut deep = node("leaf", &[("x", "m")], vec![]);
        for _ in 0..10_000 {
            deep = node("n", &[], vec![deep]);
        }
        assert_eq!(flatten_validation_errors(&[deep], &[]).len(), 1);
    }

    #[test]
    fn to_array_keeps_js_semantics() {
        assert!(js::is_undefined(&to_array_value(&json!(""))));
        assert!(js::is_undefined(&to_array_value(&Value::Null)));
        assert_eq!(to_array_value(&json!(" ")), json!([" "]));
        assert_eq!(to_array_value(&json!(["a"])), json!(["a"]));
        let reordered = to_array_value(&json!({"b": 1, "4294967295": 2, "1": 3, "0": 4}));
        let keys: Vec<&String> = reordered[0]
            .as_object()
            .map(|m| m.keys().collect())
            .unwrap_or_default();
        assert_eq!(keys, ["0", "1", "b", "4294967295"]);
    }
}
