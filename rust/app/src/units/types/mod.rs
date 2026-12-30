//! Rust wire types for the files of `packages/types/src/` listed below.
//!
//! The TS files hold only interfaces and `as const` arrays (no functions but `isTotpChallenge`), so
//! there is nothing to bridge or record. These types serialize to the same JSON the TS types describe, and the tests
//! check them against the TS source so a change on either side fails `cargo test`.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by route units as they are ported off the original"
    )
)]

pub mod activity;
pub mod analytics;
pub mod briefing;
pub mod common;
pub mod enums;
pub mod event;
pub mod events;
pub mod integration;
pub mod message;
pub mod note;
pub mod project;
pub mod reminder;
pub mod tag;
pub mod task;
pub mod user;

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
        let mut lines = body.lines().take_while(|l| !l.starts_with('}'));
        while let Some(line) = lines.next() {
            let mut line = line.trim().to_owned();
            if in_comment || line.starts_with("/*") {
                in_comment = !line.ends_with("*/");
                continue;
            }
            // An index signature holds any other key; its type has a test of its own.
            if line.starts_with('[') {
                continue;
            }
            // An object type written over several lines.
            while line.ends_with('{') || (line.contains(": {") && !line.contains('}')) {
                line.push_str(lines.next().expect("the end of the object type").trim());
            }
            let Some((field, rest)) = line.split_once(':') else {
                assert!(
                    line.is_empty() || line.starts_with("//"),
                    "unread line: {line}"
                );
                continue;
            };
            let rest = rest.split("; //").next().unwrap_or(rest);
            let ts_type = rest.trim().trim_end_matches(';').trim();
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
    fn sample(source: &str, ts_type: &str) -> Value {
        if let Some(item) = ts_type.strip_suffix("[]") {
            return Value::Array(vec![sample(source, item)]);
        }
        if let Some(item) = ts_type
            .strip_prefix("Array<")
            .and_then(|t| t.strip_suffix('>'))
        {
            return Value::Array(vec![sample(source, item)]);
        }
        if let Some(body) = ts_type.strip_prefix('{').and_then(|t| t.strip_suffix('}')) {
            let parts = body.split(';').filter(|p| !p.trim().is_empty());
            return parts
                .map(|p| p.split_once(':').expect("a field"))
                .map(|(k, t)| (k.trim().to_owned(), sample(source, t.trim())))
                .collect();
        }
        if ts_type.starts_with('"') {
            return literals(ts_type).remove(0).into();
        }
        if source.contains(&format!("export interface {ts_type} ")) {
            return object(source, &fields(source, ts_type)).into();
        }
        if let Some((_, alias)) = source.split_once(&format!("export type {ts_type} =")) {
            return literals(alias).remove(0).into();
        }
        match ts_type {
            "string" | "EntityId" | "IsoDateTime" => "s".into(),
            "number" => 1.into(),
            "boolean" | "true" => true.into(),
            "Record<string, unknown>" => serde_json::json!({"k": [1, null]}),
            "ActivityAction" => "TASK_CREATED".into(),
            "EntityType" => "TASK".into(),
            "AnalyticsPeriod" => "DAY".into(),
            "TimeEntrySource" => "MANUAL".into(),
            "EventCategory" => "OTHER".into(),
            "EventStatus" => "CONFIRMED".into(),
            "ReminderChannel" => "BROWSER".into(),
            "ReminderStatus" => "SCHEDULED".into(),
            "NotificationPriority" => "NORMAL".into(),
            "NotificationType" => super::enums::NotificationType::ALL[0].as_str().into(),
            "IntegrationProviderType" => super::enums::IntegrationProviderType::ALL[0]
                .as_str()
                .into(),
            "IntegrationStatus" => "DISCONNECTED".into(),
            "MessageSource" => super::enums::MessageSource::ALL[0].as_str().into(),
            "EmailFolder" => "INBOX".into(),
            "TaskStatus" => "TODO".into(),
            "TaskPriority" => "LOW".into(),
            "RecurrenceFrequency" => "NONE".into(),
            "ProjectStatus" => "PLANNING".into(),
            "NoteType" => "NOTE".into(),
            "ProjectMemberRole" => "OWNER".into(),
            other => panic!("no sample for TS type {other}"),
        }
    }

    fn object(source: &str, fields: &[Field]) -> Map<String, Value> {
        fields
            .iter()
            .map(|f| (f.name.clone(), sample(source, &f.ts_type)))
            .collect()
    }

    /// The string literals of a union, up to its `;`.
    fn literals(union: &str) -> Vec<String> {
        let union = union.split(';').next().unwrap_or_default();
        union
            .split('"')
            .skip(1)
            .step_by(2)
            .map(Into::into)
            .collect()
    }

    fn read(file: &str) -> String {
        let path = format!(
            "{}/../../packages/types/src/{file}",
            env!("CARGO_MANIFEST_DIR")
        );
        std::fs::read_to_string(path).expect("TS source")
    }

    /// `all` are the literals of the union written after `marker`, in order.
    pub(crate) fn check_literals<T: Serialize + DeserializeOwned>(
        file: &str,
        marker: &str,
        all: &[T],
    ) {
        let source = read(file);
        let (_, union) = source
            .split_once(marker)
            .expect("the union in the TS source");
        let ts = literals(union);
        assert_eq!(serde_json::to_value(all).unwrap(), serde_json::json!(ts));
        for literal in ts {
            assert!(serde_json::from_value::<T>(literal.into()).is_ok());
        }
    }

    /// `T` has exactly the interface's keys, needs the ones without `?`, takes `null` where the TS
    /// type does, and writes back what it read.
    pub(crate) fn check<T: Serialize + DeserializeOwned>(file: &str, name: &str) {
        let source = read(file);
        let fields = fields(&source, name);
        let full = object(&source, &fields);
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
