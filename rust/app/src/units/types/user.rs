//! `packages/types/src/user.ts`: users, sessions, sign-in, two-factor and web push.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! Register and sign-in (`toPublicUser` in `auth.service.ts`) also send `emailVerified`, between
//! `themePreference` and `createdAt`; the routes that use `PUBLIC_USER_SELECT` do not.
//!
//! Types that hold a password, code, token or key have no `Debug`, so they cannot reach a log by
//! accident.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::common::{EntityId, Timestamped, True};

/// `ThemePreference`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ThemePreference {
    #[serde(rename = "dark")]
    Dark,
    #[serde(rename = "light")]
    Light,
    #[serde(rename = "system")]
    System,
}

/// `User`. Fields are in the order of `PUBLIC_USER_SELECT` (`apps/api/src/users/public-user.ts`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub id: EntityId,
    pub email: String,
    pub name: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub avatar_url: Option<String>,
    pub timezone: String,
    pub locale: String,
    pub theme_preference: ThemePreference,
    #[serde(flatten)]
    pub timestamps: Timestamped,
}

/// `UpdateUserSettingsInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserSettingsInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locale: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_preference: Option<ThemePreference>,
}

/// `UserSession`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSession {
    pub id: EntityId,
    #[serde(deserialize_with = "Option::deserialize")]
    pub user_agent: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub ip_address: Option<String>,
    pub expires_at: String,
    pub created_at: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub revoked_at: Option<String>,
    pub current: bool,
}

/// `ChangePasswordInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordInput {
    pub current_password: String,
    pub new_password: String,
}

/// `DeleteAccountInput.confirm`: `"DELETE"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeleteConfirmation {
    #[serde(rename = "DELETE")]
    Delete,
}

/// `DeleteAccountInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteAccountInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confirm: Option<DeleteConfirmation>,
}

/// `UserDataExport`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserDataExport {
    pub exported_at: String,
    pub user: User,
    /// The other collections, by name.
    #[serde(flatten)]
    pub collections: Map<String, Value>,
}

/// `AuthLoginInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthLoginInput {
    pub email: String,
    pub password: String,
}

/// `AuthRegisterInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthRegisterInput {
    pub email: String,
    pub password: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
}

/// `GoogleAuthInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthInput {
    pub credential: String,
}

/// `ForgotPasswordInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgotPasswordInput {
    pub email: String,
}

/// `ResetPasswordInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetPasswordInput {
    pub token: String,
    pub password: String,
}

/// `VerifyResetTokenResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyResetTokenResult {
    pub valid: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}

/// `AuthMessageResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthMessageResult {
    pub message: String,
}

/// `AuthSessionResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSessionResult {
    pub user: User,
}

/// `AuthRegisterResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthRegisterResult {
    pub message: String,
}

/// `TotpChallengeResult`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpChallengeResult {
    pub requires_totp: True,
    pub challenge_id: EntityId,
    pub challenge_token: String,
}

/// `TotpLoginInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpLoginInput {
    pub challenge_id: EntityId,
    pub challenge_token: String,
    /// 6-digit authenticator code or a one-time backup code.
    pub code: String,
}

/// `TotpCodeInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpCodeInput {
    pub code: String,
}

/// `TotpDisableInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpDisableInput {
    pub code: String,
    /// Required for password accounts; ignored for Google-only accounts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
}

/// `TotpSetupResult`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpSetupResult {
    pub secret: String,
    pub otpauth_uri: String,
}

/// `TotpConfirmResult`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpConfirmResult {
    pub enabled: True,
    /// Plaintext one-time backup codes — shown to the user exactly once.
    pub backup_codes: Vec<String>,
}

/// `TotpStatusResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpStatusResult {
    pub enabled: bool,
}

/// `SudoInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SudoInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// TOTP authenticator code or one-time backup code.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// Fresh Google ID token bound to this user's linked Google account.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credential: Option<String>,
}

/// `SudoResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SudoResult {
    pub sudo_verified_at: String,
    pub expires_at: String,
}

/// `PushSubscriptionInput`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushSubscriptionInput {
    pub endpoint: String,
    pub keys: PushSubscriptionKeys,
}

/// One `PushSubscriptionInput` part: `{ p256dh: string; auth: string }`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushSubscriptionKeys {
    pub p256dh: String,
    pub auth: String,
}

/// `PushSubscriptionRecord`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushSubscriptionRecord {
    pub id: EntityId,
    pub endpoint: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub user_agent: Option<String>,
    pub created_at: String,
}

/// `VapidPublicKeyResult`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VapidPublicKeyResult {
    pub public_key: String,
}

/// `AuthLoginResult = AuthSessionResult | TotpChallengeResult`.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AuthLoginResult {
    Challenge(TotpChallengeResult),
    Session(AuthSessionResult),
}

impl AuthLoginResult {
    /// `isTotpChallenge`.
    pub fn is_totp_challenge(&self) -> bool {
        matches!(self, Self::Challenge(_))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::{check, check_literals};

    const TS: &str = "user.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<User>(TS, "User");
        check::<UpdateUserSettingsInput>(TS, "UpdateUserSettingsInput");
        check::<UserSession>(TS, "UserSession");
        check::<ChangePasswordInput>(TS, "ChangePasswordInput");
        check::<DeleteAccountInput>(TS, "DeleteAccountInput");
        check::<UserDataExport>(TS, "UserDataExport");
        check::<AuthLoginInput>(TS, "AuthLoginInput");
        check::<AuthRegisterInput>(TS, "AuthRegisterInput");
        check::<GoogleAuthInput>(TS, "GoogleAuthInput");
        check::<ForgotPasswordInput>(TS, "ForgotPasswordInput");
        check::<ResetPasswordInput>(TS, "ResetPasswordInput");
        check::<VerifyResetTokenResult>(TS, "VerifyResetTokenResult");
        check::<AuthMessageResult>(TS, "AuthMessageResult");
        check::<AuthSessionResult>(TS, "AuthSessionResult");
        check::<AuthRegisterResult>(TS, "AuthRegisterResult");
        check::<TotpChallengeResult>(TS, "TotpChallengeResult");
        check::<TotpLoginInput>(TS, "TotpLoginInput");
        check::<TotpCodeInput>(TS, "TotpCodeInput");
        check::<TotpDisableInput>(TS, "TotpDisableInput");
        check::<TotpSetupResult>(TS, "TotpSetupResult");
        check::<TotpConfirmResult>(TS, "TotpConfirmResult");
        check::<TotpStatusResult>(TS, "TotpStatusResult");
        check::<SudoInput>(TS, "SudoInput");
        check::<SudoResult>(TS, "SudoResult");
        check::<PushSubscriptionInput>(TS, "PushSubscriptionInput");
        check::<PushSubscriptionRecord>(TS, "PushSubscriptionRecord");
        check::<VapidPublicKeyResult>(TS, "VapidPublicKeyResult");
    }

    #[test]
    fn literals_match_the_ts_unions() {
        check_literals(
            TS,
            "export type ThemePreference =",
            &[
                ThemePreference::Dark,
                ThemePreference::Light,
                ThemePreference::System,
            ],
        );
        check_literals(TS, "confirm?: ", &[DeleteConfirmation::Delete]);
    }

    #[test]
    fn user_keys_come_in_the_originals_order() {
        let json = r#"{"id":"u","email":"e","name":"n","avatarUrl":null,"timezone":"UTC","locale":"en","themePreference":"dark","createdAt":"a","updatedAt":"b"}"#;
        let value: User = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&value).unwrap(), json);
    }

    #[test]
    fn login_result_reads_by_requires_totp() {
        let read = |json: &str| serde_json::from_str::<AuthLoginResult>(json);
        let challenge = r#"{"requiresTotp":true,"challengeId":"c","challengeToken":"t"}"#;
        assert!(read(challenge).unwrap().is_totp_challenge());
        let session = r#"{"user":{"id":"u","email":"e","name":"n","avatarUrl":null,"timezone":"UTC","locale":"en","themePreference":"system","createdAt":"a","updatedAt":"b"}}"#;
        assert!(!read(session).unwrap().is_totp_challenge());
        assert!(read(&challenge.replace("true", "false")).is_err());
    }

    #[test]
    fn export_keeps_every_collection_in_order() {
        let json = r#"{"exportedAt":"a","user":{"id":"u","email":"e","name":"n","avatarUrl":null,"timezone":"UTC","locale":"en","themePreference":"light","createdAt":"a","updatedAt":"b"},"tasks":[{"id":"t"}],"habits":[]}"#;
        let export: UserDataExport = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&export).unwrap(), json);
    }
}
