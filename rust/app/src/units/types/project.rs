//! `packages/types/src/project.ts`: projects, members and their inputs.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! `Project` mirrors the TS interface, which the original's `/projects` routes do not send: they
//! send the Prisma columns, `progress` and `taskStats`, with no `progressPercent` or `tagIds`
//! (`apps/api/src/projects/projects.service.ts`). The route unit must send what the service sends.

use serde::{Deserialize, Serialize, Serializer};

use super::common::{EntityId, IsoDateTime, Timestamped};
use super::enums::{ProjectMemberRole, ProjectStatus, TaskPriority};
use super::task::nullable;

/// A percentage as `JSON.stringify` prints it: `50`, not `50.0`.
fn js_percent<S: Serializer>(n: &f64, s: S) -> Result<S::Ok, S::Error> {
    if n.fract() == 0.0 && n.abs() <= 100.0 {
        s.serialize_i64(*n as i64)
    } else {
        s.serialize_f64(*n)
    }
}

/// `Project`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: EntityId,
    pub owner_id: EntityId,
    pub name: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub description: Option<String>,
    pub status: ProjectStatus,
    pub priority: TaskPriority,
    #[serde(deserialize_with = "Option::deserialize")]
    pub deadline: Option<IsoDateTime>,
    #[serde(flatten)]
    pub timestamps: Timestamped,
    pub tag_ids: Vec<EntityId>,
    /// Computed from the project's tasks, never stored.
    #[serde(serialize_with = "js_percent")]
    pub progress_percent: f64,
}

/// `ProjectMember`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMember {
    pub id: EntityId,
    pub project_id: EntityId,
    pub user_id: EntityId,
    pub role: ProjectMemberRole,
    pub joined_at: IsoDateTime,
}

/// `CreateProjectInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<ProjectStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `UpdateProjectInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<ProjectStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub deadline: Option<Option<IsoDateTime>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag_ids: Option<Vec<EntityId>>,
}

/// `ProjectFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<Vec<ProjectStatus>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<Vec<TaskPriority>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "project.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<Project>(TS, "Project");
        check::<ProjectMember>(TS, "ProjectMember");
        check::<CreateProjectInput>(TS, "CreateProjectInput");
        check::<UpdateProjectInput>(TS, "UpdateProjectInput");
        check::<ProjectFilterParams>(TS, "ProjectFilterParams");
    }

    #[test]
    fn percent_prints_like_js() {
        #[derive(Serialize)]
        struct P(#[serde(serialize_with = "js_percent")] f64);
        let print = |n| serde_json::to_string(&P(n)).unwrap();
        assert_eq!(print(0.0), "0");
        assert_eq!(print(100.0), "100");
        assert_eq!(print(33.33), "33.33");
    }
}
