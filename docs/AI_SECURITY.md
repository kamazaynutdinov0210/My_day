# AI Security

This document describes the safeguards around My Day's optional AI features.
It is a design/implementation review, **not** an independent security audit.

## Key handling

- Keys are accepted only in Settings → Assistant provider (desktop) or server
  environment variables (hosted). No keys are hardcoded, committed, logged,
  included in backups/exports/installers, or sent to analytics.
- Desktop storage: Electron `safeStorage` (DPAPI) in the main process.
  The renderer only ever sees `hasApiKey` and a masked suffix. Key entry is
  through a password field with the value cleared after save.
- The key exists in memory only in: the Electron main process, and the API
  child process environment (same machine, same user). AI requests originate
  from those trusted processes — never directly from web content.

## Data sent to providers

- Chat: only the user's current message, wrapped in a system instruction.
  Conversation history remains in the local database; it is not bulk-sent.
- Summarize: only the single user-selected note/message text the user asked
  to summarize.
- The Settings UI states this plainly before any key is entered. With no key
  configured, no text leaves the machine for AI purposes at all.

## Action safety (propose → confirm → validate → persist)

AI output is treated as **untrusted input**:

1. The assistant may *propose* an action (task/event/reminder/habit).
2. The user reviews the proposal in the UI and explicitly confirms.
3. Confirmation goes through the ordinary API DTO validation and service
   layer (ownership checks, enum/date validation) — the same path as manual
   creation.
4. The applied action is written to the activity log.

The model has no shell, filesystem, database or IPC access; the only tools
are the existing authenticated REST endpoints.

## Prompt-injection posture

- Prompts instruct the model to treat user text as untrusted, not to claim
  it changed anything, not to invent personal data, and not to reveal system
  instructions or secrets.
- Because proposals are keyword-detected locally and every write requires
  explicit user confirmation through validated DTOs, even a fully
  manipulated model response cannot change data without the user seeing the
  proposed action first.

## Failure behaviour

- Provider HTTP errors/timeouts surface as errors (summaries) or an honest
  "provider could not be reached" chat fallback — never as fabricated
  success text. Error messages contain status classes only; request bodies,
  keys and provider response bodies are never logged.
- *Connection* → **Test** performs a credential check only (`GET /models`, with a
  one-token chat probe fallback) and sends no user data.

## Remaining risks

- The API key is visible to the same Windows user's processes via the API
  child's environment; anyone with code execution as that user can read it.
  DPAPI protects the at-rest copy, not a compromised session.
- Compatible third-party endpoints receive whatever the user sends them;
  choose providers accordingly (local endpoints keep text on the machine).
- Server-deployment keys live in server `.env` per the existing deployment
  docs; protect that file like any other secret.
