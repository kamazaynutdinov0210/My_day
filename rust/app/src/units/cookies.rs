//! Rust side of `apps/api/src/common/cookies.ts` (ADR-031): the gated port
//! `rust/cookies-rs/src/port.rs`, compiled in. It uses `crate::js`, declared in `main.rs`.
//!
//! The cookie parser these readers need is not ported yet (`app.setup.ts`, wave 2). It must match
//! cookie-parser 1.4.7: the FIRST of two cookies with one name wins (a `Map::insert` loop keeps the
//! last, which is another identity), an empty first one counts, `j:"x"` is the string `x`, `j:5` and
//! `j:{…}` are not strings, and `j:0`, `j:null` or broken JSON stay raw text.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the auth, guards and users port in wave 6; not routed yet"
    )
)]

use serde_json::{Map, Value, json};

#[path = "../../../cookies-rs/src/port.rs"]
pub mod port;

/// `readSessionCookie` on `request.cookies` as cookie-parser fills it.
pub fn read_session_cookie(cookies: &Map<String, Value>) -> Option<String> {
    text(port::read_session_cookie(Some(request(cookies))))
}

/// `readCsrfCookie` on `request.cookies` as cookie-parser fills it. Nothing in the API calls it:
/// `CsrfGuard` checks the `x-csrf-token` header against the session token's HMAC, and comparing the
/// header with this cookie instead would be weaker.
pub fn read_csrf_cookie(cookies: &Map<String, Value>) -> Option<String> {
    text(port::read_csrf_cookie(Some(request(cookies))))
}

/// cookie-parser turns a `j:{…}` cookie into an object. The port would read `{"$utf16": …}` there as
/// the bridge's marker for a string, so only real strings go in: nothing else can be a token.
fn request(cookies: &Map<String, Value>) -> Value {
    let strings = cookies.iter().filter(|(_, value)| value.is_string());
    let strings: Map<_, _> = strings.map(|(k, v)| (k.clone(), v.clone())).collect();
    json!({ "cookies": strings })
}

fn text(cookie: Result<Option<Value>, String>) -> Option<String> {
    match cookie {
        Ok(Some(Value::String(token))) => Some(token),
        _ => None,
    }
}

#[cfg(test)]
mod app_tests {
    use super::*;

    fn cookies(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    /// Spelled out, so that a typo in the port's constants fails here too.
    #[test]
    fn cookie_names_are_the_originals() {
        let names = |secure| {
            let session = port::session_cookie_name(secure).unwrap();
            (session, port::csrf_cookie_name(secure).unwrap())
        };
        let both = |session: &str, csrf: &str| (session.to_owned(), csrf.to_owned());
        assert_eq!(names(false), both("my_day_session", "my_day_csrf"));
        let host = both("__Host-my_day_session", "__Host-my_day_csrf");
        assert_eq!(names(true), host);
    }

    /// The names `AuthService` sets are names the readers accept, with and without `Secure`.
    #[test]
    fn reads_back_the_cookies_the_api_sets() {
        for secure in [true, false] {
            let jar = cookies(json!({
                port::session_cookie_name(secure).unwrap(): "session",
                port::csrf_cookie_name(secure).unwrap(): "csrf",
            }));
            assert_eq!(read_session_cookie(&jar).as_deref(), Some("session"));
            assert_eq!(read_csrf_cookie(&jar).as_deref(), Some("csrf"));
        }
    }

    #[test]
    fn reads_each_token_from_its_own_cookies() {
        let jar = cookies(json!({
            port::SESSION_COOKIE: "session",
            port::HOST_CSRF_COOKIE: "host-csrf",
            port::CSRF_COOKIE: "csrf",
        }));
        assert_eq!(read_session_cookie(&jar).as_deref(), Some("session"));
        assert_eq!(read_csrf_cookie(&jar).as_deref(), Some("host-csrf"));
        assert_eq!(read_session_cookie(&Map::new()), None);
    }

    /// `Cookie: __Host-my_day_session=j:{"$utf16":[97]}`: an object in Node, so not a token.
    #[test]
    fn json_cookies_are_not_bridge_markers() {
        let jar = cookies(json!({
            port::HOST_SESSION_COOKIE: { "$utf16": [97] },
            port::SESSION_COOKIE: "session",
        }));
        assert_eq!(read_session_cookie(&jar).as_deref(), Some("session"));
    }
}
