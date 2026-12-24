//! Rust side of `apps/desktop/src/ai-config.ts` (desktop main-process core, ADR-007; wired into
//! the Tauri core in wave 11, ADR-019).
//!
//! The logic is the gated port `rust/ai-config-rs/src/port.rs`, compiled in here as-is:
//! `load_ai_config`, `save_ai_config`, `ai_env_value` (`aiEnv`), `test_ai_provider` and the
//! AI base-URL policy (`allowed_base_url` = `isAllowedAiBaseUrl`, `sanitize_units` =
//! `sanitizeAiBaseUrl`), generic over `port::Effects`. This file gives them the real effects:
//! - `settings/ai-config.json` through `std::fs`: `exists` is `Path::exists` (false on any error,
//!   like `existsSync`), `write` creates or truncates (`writeFileSync`'s `'w'`). A failed write
//!   becomes the error Node's `fs` throws on Windows (libuv's mapping): `ENOENT` (no such file or
//!   folder), `EISDIR` (the path is a folder: Windows says access denied, libuv checks for a
//!   folder), `EPERM` (access denied: a read-only file, and a hidden or system file, which
//!   `CREATE_ALWAYS` refuses where Rust's open-then-truncate would succeed), `EBUSY` (sharing or
//!   lock violation), `ENOSPC` (disk full) and the rest of libuv's table, by Windows error code
//!   (a bad name like `a?b` is `ENOENT`; a missing network share, like every code libuv does not
//!   map, is `UNKNOWN: unknown error`). An error opening the file reads
//!   `<CODE>: <description>, open '<path>'` (syscall `open`); one writing to it reads
//!   `<CODE>: <description>, write` (syscall `write`).
//! - `fetch` through `reqwest`, set up as undici's: no proxy (Node's `fetch` ignores the proxy
//!   variables), undici's default headers (`accept`, `accept-language`, `sec-fetch-mode`,
//!   `user-agent: node`, `accept-encoding`), no `Referer`, up to 20 redirects, a redirect to a URL
//!   with credentials refused, the per-request timeout (`AbortSignal.timeout`, up to the response
//!   headers; the body is never read), header values sent as Latin-1 bytes after undici's
//!   leading/trailing HTTP white-space strip. `port::request_refused` has already turned away
//!   what `new Request` throws on. A 1xx final status and a redirect status with a `Location`
//!   reqwest did not follow (unparseable) are network errors, as in undici.
//!
//! Differences from the original:
//! - TLS is rustls with the Mozilla `webpki-roots` set (ADR-032), close to Node's bundled CA
//!   store but not identical to it, and blind to the Windows certificate store, as Node is by
//!   default. A provider behind a corporate TLS-inspecting proxy or a private CA is unreachable
//!   here, as in Node without `NODE_EXTRA_CA_CERTS`, which this port does not read.
//! - reqwest drops `Authorization` on a redirect that changes host or port, undici on any
//!   cross-origin one. A redirect that changes only the scheme (`https://h:8443` to
//!   `http://h:8443`) would keep the key in reqwest, so here it is refused (unreachable), where
//!   undici follows it without the key.
//! - A header value with a control character other than NUL, CR and LF (a key with `\u{1}` or
//!   DEL) is sent by undici but refused by `http::HeaderValue`: here the test says the provider is
//!   unreachable. The request URL is parsed by the `url` crate without the port's `xn--` retry, so
//!   a host like `xn--a.example` that Node would look up is unreachable here.
//! - hyper is more lenient than undici with a broken server: a response with both
//!   `Content-Length` and `Transfer-Encoding`, bare-LF line endings, or `100 Continue` before the
//!   final status is read as the status it carries, where undici fails the request. A `Location`
//!   with a raw non-ASCII byte is not followed (undici follows it percent-encoded).
//! - Closing the file ignores an error (`closeSync` in Node throws it: a delayed-write failure on
//!   a network drive). The path in a message is shown as the caller built it (`PathBuf::join`),
//!   where Node shows `path.join`'s normalized form.
//! - Recorded on Node 26 (ada 4.1.1); the shipped Electron 45 runs Node 24 (ada 4.0.0), whose
//!   verdicts on some non-ASCII `https` hosts differ (no `http` verdict differs).

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by the Tauri core's `ai:*` commands and the API environment (wave 11)"
    )
)]

#[path = "../../../ai-config-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated port; its bridge-only scenario code is unused here"
)]
pub mod port;

use port::{AiConfig, Effects, FsError, Request};
use serde_json::Value;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The real file and network.
pub struct Live {
    file: PathBuf,
    client: reqwest::Client,
}

impl Live {
    /// Effects on `ai_config_file` (`DataPaths.aiConfigFile`).
    pub fn new(ai_config_file: PathBuf) -> Result<Self, String> {
        use reqwest::header::{HeaderMap, HeaderValue};
        let mut headers = HeaderMap::new();
        for (name, value) in [
            ("accept", "*/*"),
            ("accept-language", "*"),
            ("sec-fetch-mode", "cors"),
            ("user-agent", "node"),
            ("accept-encoding", "gzip, deflate"),
        ] {
            headers.insert(name, HeaderValue::from_static(value));
        }
        let policy = reqwest::redirect::Policy::custom(|attempt| {
            let next = attempt.url();
            let scheme_only = attempt.previous().last().is_some_and(|prev| {
                prev.scheme() != next.scheme()
                    && prev.host_str() == next.host_str()
                    && prev.port_or_known_default() == next.port_or_known_default()
            });
            if attempt.previous().len() > 20 {
                attempt.error("redirect count exceeded")
            } else if !next.username().is_empty() || next.password().is_some() {
                attempt.error("redirect location cannot include credentials")
            } else if scheme_only {
                attempt.error("a scheme-only redirect would keep Authorization")
            } else {
                attempt.follow()
            }
        });
        let client = reqwest::Client::builder()
            .no_proxy()
            .default_headers(headers)
            .referer(false)
            .redirect(policy)
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Live {
            file: ai_config_file,
            client,
        })
    }
}

/// Node's error for a failed `syscall` (`open`, `read` or `write`) on `path` (libuv's Windows
/// mapping). Also used by `secure_config`.
pub(crate) fn fs_error(err: &std::io::Error, path: &Path, syscall: &str) -> FsError {
    // libuv's `uv_translate_sys_error` for the Windows errors an open or a write can give; any
    // other code is `UNKNOWN: unknown error`. An error with no OS code (the hidden-file check)
    // goes by its kind.
    let code = match (err.raw_os_error(), err.kind()) {
        (Some(5) | None, ErrorKind::PermissionDenied) if syscall == "open" && path.is_dir() => {
            "EISDIR"
        }
        (Some(5 | 1314) | None, ErrorKind::PermissionDenied) => "EPERM",
        (Some(2 | 3 | 15 | 123 | 126 | 161 | 203 | 267 | 1921 | 4392), _)
        | (None, ErrorKind::NotFound) => "ENOENT",
        (Some(32 | 33 | 170 | 231), _) => "EBUSY",
        (Some(39 | 112), _) => "ENOSPC",
        (Some(19), _) => "EROFS",
        (Some(206), _) => "ENAMETOOLONG",
        (Some(80 | 183), _) => "EEXIST",
        (Some(4), _) => "EMFILE",
        (Some(998 | 1920), _) => "EACCES",
        _ => "UNKNOWN",
    };
    let text = match code {
        "EISDIR" => "illegal operation on a directory",
        "EPERM" => "operation not permitted",
        "ENOENT" => "no such file or directory",
        "EBUSY" => "resource busy or locked",
        "ENOSPC" => "no space left on device",
        "EROFS" => "read-only file system",
        "ENAMETOOLONG" => "name too long",
        "EEXIST" => "file already exists",
        "EMFILE" => "too many open files",
        "EACCES" => "permission denied",
        _ => "unknown error",
    };
    let message = match syscall {
        "open" => format!("{code}: {text}, open '{}'", path.display()),
        _ => format!("{code}: {text}, {syscall}"),
    };
    FsError {
        code: code.into(),
        syscall: syscall.into(),
        message,
    }
}

/// `CreateFileW(CREATE_ALWAYS)`, which Node's `writeFileSync` uses, fails with access denied on
/// an existing hidden or system file.
#[cfg(windows)]
fn create_always_refuses(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;
    std::fs::metadata(path)
        .is_ok_and(|m| m.is_file() && m.file_attributes() & HIDDEN_OR_SYSTEM != 0)
}

#[cfg(not(windows))]
fn create_always_refuses(_: &Path) -> bool {
    false
}

/// `readFileSync(path)` with Node's error. Also used by `backup_config`.
pub(crate) fn read_like_node(path: &Path) -> Result<Vec<u8>, FsError> {
    std::fs::read(path).map_err(|e| fs_error(&e, path, "open"))
}

/// `writeFileSync(path, bytes)` with Node's errors (see the module docs). Also used by
/// `backup_config`.
pub(crate) fn write_like_node(path: &Path, bytes: &[u8]) -> Result<(), FsError> {
    use std::io::Write;
    if create_always_refuses(path) {
        let denied = std::io::Error::from(ErrorKind::PermissionDenied);
        return Err(fs_error(&denied, path, "open"));
    }
    let mut file = std::fs::File::create(path).map_err(|e| fs_error(&e, path, "open"))?;
    file.write_all(bytes)
        .map_err(|e| fs_error(&e, path, "write"))
}

impl Effects for Live {
    fn exists(&self) -> bool {
        self.file.exists()
    }

    fn read(&self) -> Result<Vec<u8>, FsError> {
        read_like_node(&self.file)
    }

    fn write(&self, bytes: &[u8]) -> Result<(), FsError> {
        write_like_node(&self.file, bytes)
    }

    async fn fetch(&self, request: &Request) -> Result<u16, ()> {
        let url = reqwest::Url::parse(&String::from_utf16_lossy(&request.url)).map_err(|_| ())?;
        let method = if request.method == "POST" {
            reqwest::Method::POST
        } else {
            reqwest::Method::GET
        };
        let mut builder = self
            .client
            .request(method, url)
            .timeout(Duration::from_millis(request.timeout_ms));
        for (name, value) in &request.headers {
            let http_space = |u: &u16| matches!(*u, 0x09 | 0x0A | 0x0D | 0x20);
            let start = value
                .iter()
                .position(|u| !http_space(u))
                .unwrap_or(value.len());
            let end = value
                .iter()
                .rposition(|u| !http_space(u))
                .map_or(start, |i| i + 1);
            // INFALLIBLE: `request_refused` let only code units up to 0xFF through.
            let bytes: Vec<u8> = value[start..end]
                .iter()
                .map(|&u| u8::try_from(u).unwrap_or(b'?'))
                .collect();
            let value = reqwest::header::HeaderValue::from_bytes(&bytes).map_err(|_| ())?;
            builder = builder.header(*name, value);
        }
        if let Some(body) = &request.body {
            builder = builder.body(body.clone());
        }
        let response = builder.send().await.map_err(|_| ())?;
        let status = response.status().as_u16();
        let unfollowed = matches!(status, 301 | 302 | 303 | 307 | 308)
            && response.headers().contains_key(reqwest::header::LOCATION);
        if status < 200 || unfollowed {
            return Err(());
        }
        Ok(status)
    }
}

/// `loadAiConfig(paths)`.
pub(crate) fn load(live: &Live) -> AiConfig {
    port::load_ai_config(live)
}

/// `saveAiConfig(paths, config)`.
pub(crate) fn save(live: &Live, config: &AiConfig) -> Result<AiConfig, FsError> {
    port::save_ai_config(live, config)
}

/// `aiEnv(config, apiKey)`: the API's AI environment variables, in order.
pub(crate) fn env(config: &AiConfig, api_key: &[u16]) -> Result<Value, String> {
    port::ai_env_value(&config.to_value(), crate::js::utf16_string(api_key))
}

/// `testAiProvider(config, apiKey)`: `(ok, message)`.
pub(crate) async fn test_provider(
    live: &Live,
    config: &AiConfig,
    api_key: &[u16],
) -> (bool, Vec<u16>) {
    port::test_ai_provider(live, config, api_key).await
}

/// `isAllowedAiBaseUrl(value)` (the IPC validator in `main.ts` uses it).
pub(crate) fn is_allowed_base_url(value: &[u16]) -> bool {
    port::allowed_base_url(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use port::units;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// Request line, `Authorization`, body, lowercased head.
    type Seen = (String, String, String, String);

    fn config(base_url: &str, model: &str) -> AiConfig {
        AiConfig {
            base_url: units(base_url),
            model: units(model),
            ..AiConfig::default_config()
        }
    }

    fn live_in(dir: &tempfile::TempDir) -> (Live, PathBuf) {
        let file = dir.path().join("settings").join("ai-config.json");
        (Live::new(file.clone()).expect("client"), file)
    }

    #[test]
    fn save_then_load_round_trips_through_the_real_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, file) = live_in(&dir);
        assert_eq!(load(&live), AiConfig::default_config());
        std::fs::create_dir(file.parent().expect("parent")).expect("settings dir");
        let raw = AiConfig {
            temperature: 7.0,
            max_tokens: 0.5,
            ..config(" http://127.1:8/v1 ", " m ")
        };
        let saved = save(&live, &raw).expect("saved");
        assert_eq!(
            saved,
            AiConfig {
                temperature: 2.0,
                max_tokens: 1024.0,
                ..config("http://127.1:8/v1", "m")
            }
        );
        assert_eq!(load(&live), saved);
        let text = std::fs::read_to_string(&file).expect("file");
        assert_eq!(
            text,
            "{\n  \"provider\": \"openai-compatible\",\n  \"model\": \"m\",\n  \"baseUrl\": \"http://127.1:8/v1\",\n  \"temperature\": 2,\n  \"maxTokens\": 1024\n}\n"
        );
        std::fs::write(
            &file,
            r#"{"provider":"openai","baseUrl":"http://attacker.example/v1"}"#,
        )
        .expect("tamper");
        let loaded = load(&live);
        assert!(loaded.is_openai());
        assert!(loaded.base_url.is_empty());
    }

    #[test]
    fn os_errors_follow_libuv() {
        let path = Path::new("C:/x/ai-config.json");
        let code = |os: i32, syscall: &str| {
            let e = fs_error(&std::io::Error::from_raw_os_error(os), path, syscall);
            (e.code, e.message)
        };
        let shown = path.display();
        assert_eq!(
            code(123, "open"),
            (
                "ENOENT".into(),
                format!("ENOENT: no such file or directory, open '{shown}'")
            )
        );
        assert_eq!(
            code(53, "open"),
            (
                "UNKNOWN".into(),
                format!("UNKNOWN: unknown error, open '{shown}'")
            )
        );
        assert_eq!(code(67, "open").0, "UNKNOWN");
        assert_eq!(
            code(33, "write"),
            (
                "EBUSY".into(),
                "EBUSY: resource busy or locked, write".into()
            )
        );
        assert_eq!(code(112, "write").0, "ENOSPC");
        assert_eq!(code(5, "open").0, "EPERM");
    }

    #[test]
    fn write_failures_are_node_errors_with_the_path() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, file) = live_in(&dir);
        let shown = file.display().to_string();
        let err = save(&live, &AiConfig::default_config()).expect_err("no settings dir");
        assert_eq!(
            err.message,
            format!("ENOENT: no such file or directory, open '{shown}'")
        );
        std::fs::create_dir_all(&file).expect("a folder in the file's place");
        let err = save(&live, &AiConfig::default_config()).expect_err("a folder");
        assert_eq!(
            err.message,
            format!("EISDIR: illegal operation on a directory, open '{shown}'")
        );
        assert_eq!(load(&live), AiConfig::default_config());
        std::fs::remove_dir(&file).expect("remove folder");
        std::fs::write(&file, "x").expect("file");
        let mut perms = std::fs::metadata(&file).expect("meta").permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file, perms.clone()).expect("read-only");
        let err = save(&live, &AiConfig::default_config()).expect_err("read-only");
        #[expect(
            clippy::permissions_set_readonly_false,
            reason = "undo the read-only flag the test set"
        )]
        perms.set_readonly(false);
        std::fs::set_permissions(&file, perms).expect("writable again");
        assert_eq!((err.code.as_str(), err.syscall.as_str()), ("EPERM", "open"));
        assert_eq!(
            err.message,
            format!("EPERM: operation not permitted, open '{shown}'")
        );
    }

    #[test]
    fn env_matches_the_gated_scenario_run() {
        let cfg = config("http://attacker.example/v1", "m");
        let gated = port::ai_env_once(
            json!({"config": {"provider": "openai-compatible", "model": "m", "baseUrl": "http://attacker.example/v1",
                "temperature": 0.3, "maxTokens": 1024}, "apiKey": "sk-test"})
            .to_string(),
        )
        .expect("gated");
        assert_eq!(env(&cfg, &units("sk-test")).expect("env"), gated);
        assert!(is_allowed_base_url(&units("http://[::1]:11434/v1")));
        assert!(!is_allowed_base_url(&units("http://localhost./v1")));
    }

    /// A one-shot HTTP/1.1 server: answers each connection with the next status and extra header
    /// lines (`{origin}` replaced by its own origin) and returns what it received (request line,
    /// `Authorization`, body, the lowercased head).
    async fn serve(
        replies: Vec<(u16, &'static str)>,
    ) -> (String, tokio::task::JoinHandle<Vec<Seen>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind");
        let base = format!(
            "http://127.0.0.1:{}/v1/",
            listener.local_addr().expect("addr").port()
        );
        let origin = base.trim_end_matches("/v1/").to_string();
        let task = tokio::spawn(async move {
            let mut seen = Vec::new();
            for (status, extra) in replies {
                let (mut socket, _) = listener.accept().await.expect("accept");
                let mut data = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = socket.read(&mut buf).await.expect("read");
                    data.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&data).to_string();
                    if let Some(end) = text.find("\r\n\r\n") {
                        let head = text[..end].to_lowercase();
                        let length = head
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length: "))
                            .map_or(0, |v| v.trim().parse::<usize>().unwrap_or(0));
                        if data.len() >= end + 4 + length || n == 0 {
                            let line = text.lines().next().unwrap_or("").to_string();
                            let auth = text
                                .lines()
                                .find_map(|l| {
                                    l.strip_prefix("authorization: ")
                                        .or(l.strip_prefix("Authorization: "))
                                })
                                .unwrap_or("")
                                .to_string();
                            seen.push((line, auth, text[end + 4..].to_string(), head));
                            break;
                        }
                    }
                }
                let reply = format!(
                    "HTTP/1.1 {status} X\r\n{}content-length: 0\r\nconnection: close\r\n\r\n",
                    extra.replace("{origin}", &origin)
                );
                socket.write_all(reply.as_bytes()).await.expect("write");
            }
            seen
        });
        (base, task)
    }

    #[tokio::test]
    async fn provider_test_over_http_matches_the_gated_scenario_run() {
        let (base, server) = serve(vec![(404, ""), (200, "")]).await;
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, _) = live_in(&dir);
        let cfg = config(&base, "m \"q\"");
        let (ok, message) = test_provider(&live, &cfg, &units("sk-test ")).await;
        let seen = server.await.expect("server");
        let scenario = json!({"config": {"provider": "openai-compatible", "model": "m \"q\"", "baseUrl": base,
            "temperature": 0.3, "maxTokens": 1024}, "apiKey": "sk-test ", "replies": [{"status": 404}, {"status": 200}]});
        let gated = port::test_ai_provider_once(scenario.to_string())
            .await
            .expect("gated");
        assert_eq!(
            json!({"ok": ok, "message": String::from_utf16_lossy(&message)}),
            gated["result"]
        );
        let requests = gated["requests"].as_array().expect("requests");
        assert_eq!(seen.len(), requests.len());
        for ((line, auth, body, head), request) in seen.iter().zip(requests) {
            let url = request["url"].as_str().expect("url");
            let path = url.trim_start_matches(base.trim_end_matches("/v1/"));
            assert_eq!(
                *line,
                format!(
                    "{} {path} HTTP/1.1",
                    request["method"].as_str().expect("method")
                )
            );
            assert_eq!(
                auth, "Bearer sk-test",
                "undici strips trailing white space from the value"
            );
            assert_eq!(*body, request["body"].as_str().unwrap_or(""));
            assert!(
                head.contains("\r\nuser-agent: node\r\n"),
                "undici's default headers"
            );
        }
    }

    #[tokio::test]
    async fn redirects_and_broken_replies_behave_like_undici() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, _) = live_in(&dir);
        let unreachable =
            units("Could not reach the AI provider. Check the endpoint and your connection.");
        let connected = (true, units("Connected to m."));
        let (base, server) = serve(vec![(307, "location: {origin}/v1/next\r\n"), (200, "")]).await;
        assert_eq!(
            test_provider(&live, &config(&base, "m"), &units("k")).await,
            connected
        );
        let seen = server.await.expect("server");
        assert_eq!(seen[1].0, "GET /v1/next HTTP/1.1");
        assert_eq!(seen[1].1, "Bearer k", "same origin keeps the key");
        assert!(!seen[1].3.contains("referer"), "undici sends no Referer");
        for reply in [
            (307, "location: http://u:p@{origin}/v1/x\r\n"),
            (302, "location: http://[::1\r\n"),
            (101, "upgrade: x\r\nconnection: upgrade\r\n"),
        ] {
            let (base, server) = serve(vec![reply]).await;
            let result = test_provider(&live, &config(&base, "m"), &units("k")).await;
            assert_eq!(result, (false, unreachable.clone()), "{reply:?}");
            server.abort();
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_hidden_file_is_refused_like_create_always() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, file) = live_in(&dir);
        std::fs::create_dir(file.parent().expect("parent")).expect("settings dir");
        let hidden = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .attributes(0x2)
            .open(&file);
        drop(hidden.expect("hidden file"));
        let err = save(&live, &AiConfig::default_config()).expect_err("hidden");
        let shown = file.display();
        assert_eq!(
            err.message,
            format!("EPERM: operation not permitted, open '{shown}'")
        );
        assert_eq!(std::fs::read(&file).expect("untouched"), b"");
    }

    #[tokio::test]
    async fn unreachable_and_refused_requests_say_so() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, _) = live_in(&dir);
        let unreachable =
            units("Could not reach the AI provider. Check the endpoint and your connection.");
        let cfg = config(&format!("http://127.0.0.1:{port}/v1"), "m");
        assert_eq!(
            test_provider(&live, &cfg, &units("k")).await,
            (false, unreachable.clone())
        );
        let cfg = config("http://user:pass@127.0.0.1:1/v1", "m");
        assert_eq!(
            test_provider(&live, &cfg, &units("k")).await,
            (false, unreachable.clone())
        );
        assert_eq!(
            test_provider(&live, &cfg, &units("ключ")).await,
            (false, unreachable)
        );
        let none = units("No API key configured. Add one first.");
        assert_eq!(test_provider(&live, &cfg, &[]).await, (false, none));
    }

    /// Needs the internet: OpenAI's default `https` endpoint answers a dummy key with 401, which
    /// only a TLS-capable client can reach. Run with `cargo test -- --ignored`.
    #[tokio::test]
    #[ignore = "needs network access to api.openai.com"]
    async fn https_provider_is_reachable() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (live, _) = live_in(&dir);
        let cfg = config("https://api.openai.com/v1", "m");
        assert_eq!(
            test_provider(&live, &cfg, &units("not-a-real-key")).await,
            (
                false,
                units("Authentication failed (HTTP 401). Check the API key.")
            )
        );
    }
}
