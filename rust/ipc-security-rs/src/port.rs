//! The Rust port of `apps/desktop/src/ipc-security.ts`.
//!
//! Exact-origin checks for navigation/IPC senders and the one-shot dialog-selection holder.
//! URLs are parsed with the WHATWG URL Standard (`url` crate), as `new URL()` does in Node.

#![forbid(unsafe_code)]

use url::Url;

/// Port of `isExactAppOrigin` (`apps/desktop/src/ipc-security.ts:16`).
///
/// True only when `url` parses and its serialized origin equals `origin` exactly.
/// Empty or unparseable input fails closed.
pub fn is_exact_app_origin(url: String, origin: String) -> Result<bool, String> {
    if url.is_empty() || origin.is_empty() {
        return Ok(false);
    }
    Ok(Url::parse(&url).is_ok_and(|parsed| parsed.origin().ascii_serialization() == origin))
}

/// Port of `isAllowedAppNavigation` (`apps/desktop/src/ipc-security.ts:30`).
///
/// The exact app origin, or the literal `about:blank`.
pub fn is_allowed_app_navigation(url: String, origin: String) -> Result<bool, String> {
    if url == "about:blank" {
        return Ok(true);
    }
    is_exact_app_origin(url, origin)
}

/// Port of class `PendingDialogSelection` (`apps/desktop/src/ipc-security.ts:44`): holds the instance state.
pub struct PendingDialogSelection {
    pending: Option<String>,
}

impl PendingDialogSelection {
    /// Port of `PendingDialogSelection` constructor (`apps/desktop/src/ipc-security.ts:44`).
    pub fn new() -> Result<Self, String> {
        Ok(Self { pending: None })
    }

    /// Port of `PendingDialogSelection.set` (`apps/desktop/src/ipc-security.ts:47`).
    pub fn set(&mut self, path: String) -> Result<(), String> {
        self.pending = Some(path);
        Ok(())
    }

    /// Port of `PendingDialogSelection.clear` (`apps/desktop/src/ipc-security.ts:51`).
    pub fn clear(&mut self) -> Result<(), String> {
        self.pending = None;
        Ok(())
    }

    /// Port of `PendingDialogSelection.take` (`apps/desktop/src/ipc-security.ts:56`).
    ///
    /// Returns JS `null` (not `undefined`) when nothing is pending, as the original's
    /// `string | null` field does: `Option` would cross as `undefined`.
    pub fn take(&mut self) -> Result<serde_json::Value, String> {
        Ok(self
            .pending
            .take()
            .map_or(serde_json::Value::Null, serde_json::Value::String))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exact(url: &str, origin: &str) -> bool {
        is_exact_app_origin(url.into(), origin.into()).unwrap_or(false)
    }

    #[test]
    fn userinfo_trick_is_rejected() {
        assert!(!exact(
            "http://127.0.0.1:5173@evil.example/",
            "http://127.0.0.1:5173"
        ));
        assert!(exact(
            "http://127.0.0.1:5173/dashboard",
            "http://127.0.0.1:5173"
        ));
    }

    #[test]
    fn empty_and_unparseable_fail_closed() {
        assert!(!exact("", "http://127.0.0.1:5173"));
        assert!(!exact("http://127.0.0.1:5173/", ""));
        assert!(!exact("not a url", "null"));
    }

    #[test]
    fn about_blank_is_allowed_only_literally() {
        let nav = |u: &str| is_allowed_app_navigation(u.into(), String::new()).unwrap_or(false);
        assert!(nav("about:blank"));
        assert!(!nav("About:blank"));
        assert!(!nav("about:blank#x"));
    }

    #[test]
    fn take_is_one_shot() -> Result<(), String> {
        let mut holder = PendingDialogSelection::new()?;
        assert_eq!(holder.take()?, serde_json::Value::Null);
        holder.set("C:/backup".into())?;
        assert_eq!(holder.take()?, serde_json::Value::from("C:/backup"));
        assert_eq!(holder.take()?, serde_json::Value::Null);
        holder.set("x".into())?;
        holder.clear()?;
        assert_eq!(holder.take()?, serde_json::Value::Null);
        Ok(())
    }
}
