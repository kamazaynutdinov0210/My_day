//! Rust wire types for `packages/types/src/{common,enums,note,project,tag,task}.ts`.
//!
//! The TS files hold only interfaces and `as const` arrays (no functions), so there is nothing to
//! bridge or record. These types serialize to the same JSON the TS types describe, and the tests
//! check them against the TS source so a change on either side fails `cargo test`.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by route units as they are ported off the original"
    )
)]

pub mod common;
pub mod enums;
pub mod note;
pub mod project;
pub mod tag;
pub mod task;

/// Holds a Rust wire type to the TS interface of the same name.
#[cfg(test)]
pub(crate) mod ts_check {
    use serde::{Serialize, de::DeserializeOwned};
    use serde_json::{Map, Value};

    struct Field {
        name: String,
        optional: bool,
        nullable: bool,
        ts_type: String,
    }

    /// The fields of `export interface <name>`, following `extends Timestamped`.
    fn fields(source: &str, name: &str) -> Vec<Field> {
        let head = format!("export interface {name} ");
        let start = source.find(&head).expect("interface in the TS source");
        let (decl, body) = source[start..].split_once('{').unwrap();
        let mut out = Vec::new();
        if decl.contains("extends Timestamped") {
            for field in ["createdAt", "updatedAt"] {
                out.push(Field {
                    name: field.into(),
                    optional: false,
                    nullable: false,
                    ts_type: "IsoDateTime".into(),
                });
            }
        }
        let mut in_comment = false;
        for line in body.lines().take_while(|l| !l.starts_with('}')) {
            let line = line.trim();
            if in_comment || line.starts_with("/*") {
                in_comment = !line.ends_with("*/");
                continue;
            }
            let Some((field, rest)) = line.split_once(':') else {
                assert!(
                    line.is_empty() || line.starts_with("//"),
                    "unread line: {line}"
                );
                continue;
            };
            let ts_type = rest.split_once(';').expect("one field per line").0.trim();
            let nullable = ts_type.ends_with("| null");
            out.push(Field {
                name: field.trim_end_matches('?').into(),
                optional: field.ends_with('?'),
                nullable,
                ts_type: ts_type.trim_end_matches("| null").trim().into(),
            });
        }
        out
    }

    /// A value of the TS type. An unknown type name fails, so a new one cannot pass unchecked.
    fn sample(ts_type: &str) -> Value {
        if let Some(item) = ts_type.strip_suffix("[]") {
            return Value::Array(vec![sample(item)]);
        }
        match ts_type {
            "string" | "EntityId" | "IsoDateTime" => "s".into(),
            "number" => 1.into(),
            "TaskStatus" => "TODO".into(),
            "TaskPriority" => "LOW".into(),
            "RecurrenceFrequency" => "NONE".into(),
            "ProjectStatus" => "PLANNING".into(),
            "NoteType" => "NOTE".into(),
            "ProjectMemberRole" => "OWNER".into(),
            other => panic!("no sample for TS type {other}"),
        }
    }

    /// `T` has exactly the interface's keys, needs the ones without `?`, takes `null` where the TS
    /// type does, and writes back what it read.
    pub(crate) fn check<T: Serialize + DeserializeOwned>(file: &str, name: &str) {
        let path = format!(
            "{}/../../packages/types/src/{file}",
            env!("CARGO_MANIFEST_DIR")
        );
        let source = std::fs::read_to_string(path).expect("TS source");
        let fields = fields(&source, name);
        let full: Map<String, Value> = fields
            .iter()
            .map(|f| (f.name.clone(), sample(&f.ts_type)))
            .collect();
        let round = |input: &Map<String, Value>| {
            serde_json::from_value::<T>(Value::Object(input.clone()))
                .map(|v| serde_json::to_value(v).unwrap())
        };
        assert_eq!(
            round(&full).unwrap(),
            Value::Object(full.clone()),
            "{name}: full"
        );
        for field in &fields {
            let mut without = full.clone();
            without.remove(&field.name);
            match round(&without) {
                Ok(back) => {
                    assert!(field.optional, "{name}.{}: must be required", field.name);
                    assert_eq!(
                        back,
                        Value::Object(without),
                        "{name}.{}: absent",
                        field.name
                    );
                }
                Err(e) => assert!(!field.optional, "{name}.{}: {e}", field.name),
            }
            let mut null = full.clone();
            null.insert(field.name.clone(), Value::Null);
            if field.nullable {
                assert_eq!(
                    round(&null).unwrap(),
                    Value::Object(null),
                    "{name}.{}: null",
                    field.name
                );
            } else if !field.optional {
                assert!(round(&null).is_err(), "{name}.{}: takes null", field.name);
            }
        }
    }
}
