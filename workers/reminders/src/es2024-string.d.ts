// Types for String.prototype.isWellFormed, used by index.bridge.ts. Node >=22 has it, but
// target ES2022 does not declare it. Kept out of the bridge because the Rust port's recorded
// cases pin that file's SHA-256 (rust/reminders-rs/recorded-from.json). Delete with the bridge.
/// <reference lib="es2024.string" />
