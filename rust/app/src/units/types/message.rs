//! `packages/types/src/message.ts`: messages, emails and their filters.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! `messages.service.ts` and `emails.service.ts` send the Prisma row, which has `createdAt` after these
//! fields. The route units must send it too. On SQLite the row's `to` is the column's JSON text, sent as a
//! string, not as the array of `EmailMessage`.

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime};
use super::enums::{EmailFolder, IntegrationProviderType, MessageSource};

/// `Message`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: EntityId,
    pub user_id: EntityId,
    pub source: MessageSource,
    #[serde(deserialize_with = "Option::deserialize")]
    pub external_id: Option<String>,
    pub sender: String,
    pub body: String,
    pub read: bool,
    pub received_at: IsoDateTime,
}

/// `EmailMessage`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailMessage {
    pub id: EntityId,
    pub user_id: EntityId,
    pub external_id: String,
    pub provider: IntegrationProviderType,
    pub folder: EmailFolder,
    pub from: String,
    pub to: Vec<String>,
    pub subject: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub body_preview: Option<String>,
    pub read: bool,
    pub received_at: IsoDateTime,
}

/// `MessageFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<Vec<MessageSource>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<bool>,
}

/// `EmailFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<EmailFolder>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<bool>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "message.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<Message>(TS, "Message");
        check::<EmailMessage>(TS, "EmailMessage");
        check::<MessageFilterParams>(TS, "MessageFilterParams");
        check::<EmailFilterParams>(TS, "EmailFilterParams");
    }
}
