# Port rules

Behavior the port must keep exactly, learned from corrections. Every agent prompt rust-anything writes includes these rules. Edit them by hand, or add one with `rust-anything rules --add`.

- Return JS null as serde_json::Value::Null, not Option::None: Option crosses napi as undefined (ipc-security take()).
- Desktop local-proxy guard (ADR-026): a request is /api when its raw or normalized path is /api or under /api/, and non-/api requests lose x-myday-local-token and x-forwarded-* headers.
