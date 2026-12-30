//! `packages/types/src/activity.ts`: the activity log and its filters.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::common::{EntityId, IsoDateTime};
use super::enums::{ActivityAction, EntityType};

/// `ActivityLogEntry`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLogEntry {
    pub id: EntityId,
    pub user_id: EntityId,
    pub action: ActivityAction,
    pub entity_type: EntityType,
    pub entity_id: EntityId,
    #[serde(deserialize_with = "Option::deserialize")]
    pub metadata: Option<Map<String, Value>>,
    pub created_at: IsoDateTime,
}

/// `ActivityLogFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLogFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<EntityType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<Vec<ActivityAction>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<IsoDateTime>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "activity.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<ActivityLogEntry>(TS, "ActivityLogEntry");
        check::<ActivityLogFilterParams>(TS, "ActivityLogFilterParams");
    }
}
