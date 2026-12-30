import type { EntityId, Timestamped } from "./common";

export type ThemePreference = "dark" | "light" | "system";

export interface User extends Timestamped {
  id: EntityId;
  email: string;
  /** False until the link in the confirmation email has been opened. */
  emailVerified: boolean;
  name: string;
  avatarUrl: string | null;
  timezone: string;
  locale: string;
  themePreference: ThemePreference;
  // passwordHash and any credential material is NEVER part of this shared type
  // and must never be serialized to the frontend (§29 Authentication).
}

export interface UpdateUserSettingsInput {
  name?: string;
  timezone?: string;
  locale?: string;
  themePreference?: ThemePreference;
}

export interface UserSession {
  id: EntityId;
  /** Short name of the device, such as "Chrome, Windows"; null for sign-ins from before it was saved. */
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
  revokedAt: string | null;
  current: boolean;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface DeleteAccountInput {
  password?: string;
  confirm?: "DELETE";
}

export interface UserDataExport {
  exportedAt: string;
  user: User;
  [collection: string]: unknown;
}

export interface AuthLoginInput {
  email: string;
  password: string;
}

export interface AuthRegisterInput {
  email: string;
  password: string;
  name: string;
  timezone?: string;
}

export interface GoogleAuthInput {
  credential: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ResetPasswordInput {
  token: string;
  password: string;
}

export interface VerifyResetTokenResult {
  valid: boolean;
  email?: string;
}

export interface AuthMessageResult {
  message: string;
}

/** Returned on successful login/register. Session token lives only in an
 * HTTP-only cookie — it is never present in this payload. */
export interface AuthSessionResult {
  user: User;
}

/** Register response (V2 batch 4): identical for fresh and duplicate
 * emails (no account enumeration). No session is issued on register — the
 * account is activated via the verification link, then the user signs in. */
export interface AuthRegisterResult {
  message: string;
}

/** Step 1 of login for 2FA-enabled accounts (V2-05): password/Google was
 * accepted, but no session is issued until the second factor completes.
 * The client must echo challengeId + challengeToken back with the code. */
export interface TotpChallengeResult {
  requiresTotp: true;
  challengeId: EntityId;
  challengeToken: string;
}

export type AuthLoginResult = AuthSessionResult | TotpChallengeResult;

export function isTotpChallenge(result: AuthLoginResult): result is TotpChallengeResult {
  return (result as TotpChallengeResult).requiresTotp === true;
}

export interface TotpLoginInput {
  challengeId: EntityId;
  challengeToken: string;
  /** 6-digit authenticator code or a one-time backup code. */
  code: string;
}

export interface TotpCodeInput {
  code: string;
}

export interface TotpDisableInput {
  code: string;
  /** Required for password accounts; ignored for Google-only accounts. */
  password?: string;
}

export interface TotpSetupResult {
  secret: string;
  otpauthUri: string;
}

export interface TotpConfirmResult {
  enabled: true;
  /** Plaintext one-time backup codes — shown to the user exactly once. */
  backupCodes: string[];
}

export interface TotpStatusResult {
  enabled: boolean;
}

/** Step-up ("sudo", V2-09): prove one factor to unlock sensitive actions
 * for 10 minutes on the current session. Exactly one field is expected. */
export interface SudoInput {
  password?: string;
  /** TOTP authenticator code or one-time backup code. */
  code?: string;
  /** Fresh Google ID token bound to this user's linked Google account. */
  credential?: string;
}

export interface SudoResult {
  sudoVerifiedAt: string;
  expiresAt: string;
}

/** Web Push (V2-06): one browser subscription, as produced by PushManager. */
export interface PushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushSubscriptionRecord {
  id: EntityId;
  endpoint: string;
  userAgent: string | null;
  createdAt: string;
}

export interface VapidPublicKeyResult {
  publicKey: string;
}
