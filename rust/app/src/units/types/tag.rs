//! `packages/types/src/tag.ts`: tags and the create input.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime};

/// `Tag`. Fields are in the order the original sends them: the Prisma columns.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: EntityId,
    pub user_id: EntityId,
    pub name: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub color: Option<String>,
    pub created_at: IsoDateTime,
}

/// `CreateTagInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTagInput {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "tag.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<Tag>(TS, "Tag");
        check::<CreateTagInput>(TS, "CreateTagInput");
    }

    #[test]
    fn tag_keys_come_in_the_originals_order() {
        let json = r#"{"id":"g","userId":"u","name":"x","color":null,"createdAt":"a"}"#;
        let tag: Tag = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&tag).unwrap(), json);
    }
}
