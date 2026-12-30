//! `packages/types/src/analytics.ts`: snapshots and the analytics overview.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime, JsNumber};
use super::enums::AnalyticsPeriod;

/// `AnalyticsSnapshot`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSnapshot {
    pub id: EntityId,
    pub user_id: EntityId,
    pub period: AnalyticsPeriod,
    pub period_start: IsoDateTime,
    pub period_end: IsoDateTime,
    pub tasks_completed: i64,
    pub tasks_overdue: i64,
    pub completion_rate: JsNumber,
    pub scheduled_minutes: i64,
    pub actual_minutes: i64,
    pub meeting_minutes: i64,
    pub focus_minutes: i64,
    pub habits_completed: i64,
    pub computed_at: IsoDateTime,
}

/// `AnalyticsRangePreset`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AnalyticsRangePreset {
    #[serde(rename = "today")]
    Today,
    #[serde(rename = "yesterday")]
    Yesterday,
    #[serde(rename = "this_week")]
    ThisWeek,
    #[serde(rename = "last_week")]
    LastWeek,
    #[serde(rename = "this_month")]
    ThisMonth,
    #[serde(rename = "last_month")]
    LastMonth,
    #[serde(rename = "custom")]
    Custom,
}

/// `AnalyticsQueryParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsQueryParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<AnalyticsRangePreset>,
    /// Required when preset === "custom".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<IsoDateTime>,
}

/// `AnalyticsOverview`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsOverview {
    pub range: AnalyticsRange,
    pub tasks_completed: i64,
    pub tasks_overdue: i64,
    pub completion_rate: JsNumber,
    pub scheduled_minutes: i64,
    pub actual_minutes: i64,
    pub meeting_minutes: i64,
    pub focus_minutes: i64,
    pub project_progress: Vec<ProjectProgress>,
    pub trend: Vec<AnalyticsTrendPoint>,
    /// Habits (additive, computed from real HabitLog rows — no fake data).
    pub habits_active: i64,
    pub habits_completed_today: i64,
    #[serde(deserialize_with = "Option::deserialize")]
    pub habit_completion_rate: Option<JsNumber>,
}

/// One `AnalyticsOverview` part: `{ from: IsoDateTime; to: IsoDateTime }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsRange {
    pub from: IsoDateTime,
    pub to: IsoDateTime,
}

/// One `AnalyticsOverview` part: `{ projectId: EntityId; name: string; progressPercent: number }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectProgress {
    pub project_id: EntityId,
    pub name: String,
    pub progress_percent: i64,
}

/// One `AnalyticsOverview` part: `{ date: string; completedTasks: number; focusMinutes: number }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsTrendPoint {
    pub date: String,
    pub completed_tasks: i64,
    pub focus_minutes: i64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::{check, check_literals};

    const TS: &str = "analytics.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<AnalyticsSnapshot>(TS, "AnalyticsSnapshot");
        check::<AnalyticsQueryParams>(TS, "AnalyticsQueryParams");
        check::<AnalyticsOverview>(TS, "AnalyticsOverview");
    }

    #[test]
    fn literals_match_the_ts_unions() {
        check_literals(
            TS,
            "export type AnalyticsRangePreset =",
            &[
                AnalyticsRangePreset::Today,
                AnalyticsRangePreset::Yesterday,
                AnalyticsRangePreset::ThisWeek,
                AnalyticsRangePreset::LastWeek,
                AnalyticsRangePreset::ThisMonth,
                AnalyticsRangePreset::LastMonth,
                AnalyticsRangePreset::Custom,
            ],
        );
    }

    #[test]
    fn rates_print_like_js() {
        let print = |n: f64| serde_json::to_string(&JsNumber(n)).unwrap();
        assert_eq!(print(0.0), "0");
        assert_eq!(print(1.0), "1");
        assert_eq!(print(-0.0), "0");
        assert_eq!(print(2.0 / 3.0), "0.6666666666666666");
    }
}
