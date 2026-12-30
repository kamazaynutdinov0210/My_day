//! The Rust port of `apps/api/src/common/cookies.ts`.

#![forbid(unsafe_code)]

use serde_json::Value;

use crate::js;

pub const SESSION_COOKIE: &str = "my_day_session";
pub const CSRF_COOKIE: &str = "my_day_csrf";
pub const HOST_SESSION_COOKIE: &str = "__Host-my_day_session";
pub const HOST_CSRF_COOKIE: &str = "__Host-my_day_csrf";

/// Port of `sessionCookieName` (`apps/api/src/common/cookies.ts:13`).
pub fn session_cookie_name(secure: bool) -> Result<String, String> {
    Ok(if secure {
        HOST_SESSION_COOKIE
    } else {
        SESSION_COOKIE
    }
    .to_owned())
}

/// Port of `csrfCookieName` (`apps/api/src/common/cookies.ts:17`).
pub fn csrf_cookie_name(secure: bool) -> Result<String, String> {
    Ok(if secure {
        HOST_CSRF_COOKIE
    } else {
        CSRF_COOKIE
    }
    .to_owned())
}

/// Port of `readSessionCookie` (`apps/api/src/common/cookies.ts:33`).
pub fn read_session_cookie(request: Option<Value>) -> Result<Option<Value>, String> {
    Ok(read_cookie(
        request.as_ref(),
        [HOST_SESSION_COOKIE, SESSION_COOKIE],
    ))
}

/// Port of `readCsrfCookie` (`apps/api/src/common/cookies.ts:37`).
pub fn read_csrf_cookie(request: Option<Value>) -> Result<Option<Value>, String> {
    Ok(read_cookie(
        request.as_ref(),
        [HOST_CSRF_COOKIE, CSRF_COOKIE],
    ))
}

/// The first of `names` whose cookie is a non-empty string. A `Value`, so that a string with a lone
/// surrogate crosses the bridge unchanged.
fn read_cookie(request: Option<&Value>, names: [&str; 2]) -> Option<Value> {
    let cookies = request?.get("cookies")?;
    let is_text = |v: &&Value| js::string_units(v).is_some_and(|units| !units.is_empty());
    names
        .iter()
        .filter_map(|name| cookies.get(name))
        .find(is_text)
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prefers_the_host_cookie_and_skips_unusable_values() {
        let read =
            |cookies: Value| read_session_cookie(Some(json!({ "cookies": cookies }))).unwrap();
        let both = |host: Value| json!({ SESSION_COOKIE: "plain", HOST_SESSION_COOKIE: host });
        assert_eq!(read(both(json!("host"))), Some(json!("host")));
        for unusable in [
            json!(""),
            json!(null),
            json!(7),
            json!(["x"]),
            json!({ "a": "x" }),
        ] {
            assert_eq!(read(both(unusable)), Some(json!("plain")));
        }
        assert_eq!(read(json!({ CSRF_COOKIE: "csrf" })), None);
        assert_eq!(read(json!("my_day_session")), None);
        assert_eq!(read_session_cookie(None), Ok(None));
    }
}
