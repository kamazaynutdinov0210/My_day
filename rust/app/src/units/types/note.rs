//! `packages/types/src/note.ts`: notes and their inputs.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};

use super::common::{EntityId, Timestamped};
use super::enums::NoteType;
use super::task::nullable;

/// `Note`. Fields are in the order the original sends them: the Prisma columns, then `tagIds`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: EntityId,
    pub user_id: EntityId,
    pub title: String,
    pub content: String,
    #[serde(rename = "type")]
    pub note_type: NoteType,
    #[serde(deserialize_with = "Option::deserialize")]
    pub project_id: Option<EntityId>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub task_id: Option<EntityId>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub event_id: Option<EntityId>,
    #[serde(flatten)]
    pub timestamps: Timestamped,
    pub tag_ids: Vec<EntityId>,
}

/// `CreateNoteInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteInput {
    pub title: String,
    pub content: String,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub note_type: Option<NoteType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `UpdateNoteInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNoteInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub note_type: Option<NoteType>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub project_id: Option<Option<EntityId>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub task_id: Option<Option<EntityId>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub event_id: Option<Option<EntityId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `NoteFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFilterParams {
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub note_type: Option<Vec<NoteType>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "note.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<Note>(TS, "Note");
        check::<CreateNoteInput>(TS, "CreateNoteInput");
        check::<UpdateNoteInput>(TS, "UpdateNoteInput");
        check::<NoteFilterParams>(TS, "NoteFilterParams");
    }

    #[test]
    fn note_keys_come_in_the_originals_order() {
        let json = r#"{"id":"n","userId":"u","title":"x","content":"","type":"NOTE","projectId":null,"taskId":null,"eventId":null,"createdAt":"a","updatedAt":"b","tagIds":[]}"#;
        let note: Note = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&note).unwrap(), json);
    }
}
