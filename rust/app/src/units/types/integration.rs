//! `packages/types/src/integration.ts`: the integration catalog and connected accounts.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! `IntegrationProvider`, `CalendarSyncProvider` and `MessagingProvider` are not here: they are runtime
//! contracts with methods, never sent, and belong to the integrations unit.

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime};
use super::enums::{IntegrationProviderType, IntegrationStatus};

/// `IntegrationCatalogEntry`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationCatalogEntry {
    pub id: EntityId,
    pub provider: IntegrationProviderType,
    pub display_name: String,
    pub enabled: bool,
}

/// `IntegrationAccount`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationAccount {
    pub id: EntityId,
    pub user_id: EntityId,
    pub provider: IntegrationProviderType,
    pub status: IntegrationStatus,
    #[serde(deserialize_with = "Option::deserialize")]
    pub external_account_id: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub scope: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub expires_at: Option<IsoDateTime>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub last_synced_at: Option<IsoDateTime>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub last_error: Option<String>,
}

/// `ConnectIntegrationInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectIntegrationInput {
    pub auth_code: String,
    pub redirect_uri: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "integration.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<IntegrationCatalogEntry>(TS, "IntegrationCatalogEntry");
        check::<IntegrationAccount>(TS, "IntegrationAccount");
        check::<ConnectIntegrationInput>(TS, "ConnectIntegrationInput");
    }
}
