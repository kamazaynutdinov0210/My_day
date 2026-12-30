//! `packages/types/src/task.ts`: tasks, task comments and their inputs.
//!
//! TS `x?: T` is `Option<T>` left out when `None`. `x: T | null` is `Option<T>` sent as `null` and
//! required on input. `x?: T | null` is `Option<Option<T>>`: absent, `null` and a value differ
//! (an update with `null` clears the column).

use serde::{Deserialize, Deserializer, Serialize};

use super::common::{EntityId, IsoDateTime, Timestamped};
use super::enums::{RecurrenceFrequency, TaskPriority, TaskStatus};

/// Keeps a present `null` apart from an absent key.
pub(super) fn nullable<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    d: D,
) -> Result<Option<Option<T>>, D::Error> {
    Option::deserialize(d).map(Some)
}

/// `Task`. Fields are in the order the original sends them: the Prisma columns, then `tagIds`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: EntityId,
    pub user_id: EntityId,
    pub title: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub description: Option<String>,
    pub status: TaskStatus,
    pub priority: TaskPriority,
    #[serde(deserialize_with = "Option::deserialize")]
    pub due_date: Option<IsoDateTime>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub start_date: Option<IsoDateTime>,
    /// Minutes.
    #[serde(deserialize_with = "Option::deserialize")]
    pub estimated_duration: Option<i64>,
    /// Minutes.
    #[serde(deserialize_with = "Option::deserialize")]
    pub actual_duration: Option<i64>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub project_id: Option<EntityId>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub parent_task_id: Option<EntityId>,
    pub recurrence_freq: RecurrenceFrequency,
    #[serde(deserialize_with = "Option::deserialize")]
    pub recurrence_rule: Option<String>,
    #[serde(flatten)]
    pub timestamps: Timestamped,
    #[serde(deserialize_with = "Option::deserialize")]
    pub completed_at: Option<IsoDateTime>,
    pub tag_ids: Vec<EntityId>,
}

/// `TaskComment`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskComment {
    pub id: EntityId,
    pub task_id: EntityId,
    pub user_id: EntityId,
    pub body: String,
    #[serde(flatten)]
    pub timestamps: Timestamped,
}

/// `CreateTaskInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTaskInput {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<TaskStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_date: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_duration: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_task_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_freq: Option<RecurrenceFrequency>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `UpdateTaskInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTaskInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<TaskStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub due_date: Option<Option<IsoDateTime>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub start_date: Option<Option<IsoDateTime>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub estimated_duration: Option<Option<i64>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub actual_duration: Option<Option<i64>>,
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
    pub parent_task_id: Option<Option<EntityId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_freq: Option<RecurrenceFrequency>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub recurrence_rule: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `TaskFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<Vec<TaskStatus>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<Vec<TaskPriority>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_before: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_after: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub parent_task_id: Option<Option<EntityId>>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "task.ts";

    #[test]
    fn task_matches_the_ts_interface() {
        check::<Task>(TS, "Task");
        check::<TaskComment>(TS, "TaskComment");
    }

    #[test]
    fn inputs_match_the_ts_interfaces() {
        check::<CreateTaskInput>(TS, "CreateTaskInput");
        check::<UpdateTaskInput>(TS, "UpdateTaskInput");
        check::<TaskFilterParams>(TS, "TaskFilterParams");
    }

    #[test]
    fn task_keys_come_in_the_originals_order() {
        let json = r#"{"id":"t","userId":"u","title":"x","description":null,"status":"TODO","priority":"LOW","dueDate":null,"startDate":null,"estimatedDuration":30,"actualDuration":null,"projectId":null,"parentTaskId":null,"recurrenceFreq":"NONE","recurrenceRule":null,"createdAt":"a","updatedAt":"b","completedAt":null,"tagIds":["g"]}"#;
        let task: Task = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&task).unwrap(), json);
    }

    #[test]
    fn update_keeps_null_apart_from_absent() {
        let update: UpdateTaskInput = serde_json::from_str(r#"{"dueDate":null}"#).unwrap();
        assert_eq!(update.due_date, Some(None));
        assert_eq!(update.start_date, None);
        assert_eq!(
            serde_json::to_string(&update).unwrap(),
            r#"{"dueDate":null}"#
        );
    }
}
