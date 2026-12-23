# My Day — Domain Glossary

Original term → meaning → Rust name. Add terms as units introduce them.

| Term | Meaning | Rust name |
|---|---|---|
| User | Account owner (single-user-per-account); email, password hash, 2FA state | `domain::User` / `users` module |
| Session | Login session persisted in `Session`; token hash stored, cookie `myday_session` | `domain::Session` / `auth::session` |
| CSRF token | Stateless HMAC-SHA256 of the session token keyed with `CSRF_SECRET`, sent as `x-csrf-token` and cookie `myday_csrf` | `auth::csrf` |
| TOTP | Time-based one-time password (RFC 6238); secret AES-256-GCM encrypted at rest | `auth::totp` |
| Sudo | Recent re-authentication window (10 min) required for sensitive actions | `auth::sudo` |
| Trust proxy | Validated `TRUST_PROXY` setting controlling `X-Forwarded-For` trust | `common::trust_proxy` |
| Project | Container for tasks/notes with members and roles | `domain::Project` / `projects` module |
| ProjectMember | Membership and role (`ProjectMemberRole`) on a project | `domain::ProjectMember` |
| Task | Todo item with status/priority/due date, belongs to user/project | `domain::Task` / `tasks` module |
| Habit / HabitLog | Recurring habit and its per-day log entries | `domain::Habit`, `domain::HabitLog` |
| CalendarEvent / Override | Calendar event and per-occurrence overrides | `domain::CalendarEvent` |
| Reminder | Scheduled notification job (BROWSER/EMAIL/TELEGRAM) with retry count | `domain::Reminder` / `reminders` worker |
| Notification | In-app notification with expiry | `domain::Notification` |
| PushSubscription | Browser Web Push endpoint (allowlisted hosts) | `domain::PushSubscription` / `push` |
| Outbox / OutboundEmail | Queued outbound email rows and their delivery status | `domain::OutboundEmail` |
| Integration | External provider link (calendar, email, etc.) | `domain::Integration` |
| ActivityLog | Audit trail of user actions on entities | `domain::ActivityLog` |
| AnalyticsSnapshot | Aggregated analytics data per user/period | `domain::AnalyticsSnapshot` |
| TotpLoginChallenge | One-shot pending 2FA login challenge | `domain::TotpLoginChallenge` |
| TotpBackupCode | One-time recovery code (hashed) for 2FA | `domain::TotpBackupCode` |
| RateLimit | Persisted rate-limit bucket (if DB-backed) | `domain::RateLimit` |
| Outbox envelope | HTTP JSON response shape `{ success: true, data }` and error envelope | `http::envelope` |
| Data directory | `%LOCALAPPDATA%\MyDay\Data` holding db, backups, secure config | `desktop::data_dir` |
| Secure config | DPAPI/safeStorage-protected secrets file (`secure-config.json`) | `desktop::secure_config` |
