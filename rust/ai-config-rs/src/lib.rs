//! JS bindings for `apps/desktop/src/ai-config.bridge.ts`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;

/// mimalloc: faster than the system allocator per call, and batches on all cores do not
/// serialize on it.
#[cfg(feature = "global-allocator")]
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

#[allow(dead_code)]
async fn run_async<T>(f: impl std::future::Future<Output = Result<T, String>>) -> napi::Result<T> {
    use futures::FutureExt as _;
    match std::panic::AssertUnwindSafe(f).catch_unwind().await {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// `isAllowedAiBaseUrl`.
#[napi(js_name = "isAllowedAiBaseUrl")]
pub fn is_allowed_ai_base_url(value: String) -> napi::Result<bool> {
    crate::run(move || {
        let value = crate::js::from_json(&value)?;
        let out = port::is_allowed_ai_base_url(value)?;
        Ok(out)
    })
}

/// `sanitizeAiBaseUrl`.
#[napi(js_name = "sanitizeAiBaseUrl")]
pub fn sanitize_ai_base_url(value: String) -> napi::Result<String> {
    crate::run(move || {
        let value = crate::js::from_json(&value)?;
        let out = port::sanitize_ai_base_url(value)?;
        crate::js::to_json(&out)
    })
}

/// `aiEnv`.
#[napi(js_name = "aiEnv")]
pub fn ai_env(config: String, api_key: String) -> napi::Result<String> {
    crate::run(move || {
        let config = crate::js::from_json(&config)?;
        let api_key = crate::js::from_json(&api_key)?;
        let out = port::ai_env(config, api_key)?;
        crate::js::to_json(&out)
    })
}

/// `defaultAiConfig`.
#[napi(js_name = "defaultAiConfig")]
pub fn default_ai_config() -> napi::Result<String> {
    crate::run(move || {
        let out = port::default_ai_config()?;
        crate::js::to_json(&out)
    })
}

/// `openAiBaseUrl`.
#[napi(js_name = "openAiBaseUrl")]
pub fn open_ai_base_url() -> napi::Result<String> {
    crate::run(move || {
        let out = port::open_ai_base_url()?;
        Ok(out)
    })
}

/// `aiEnvOnce`.
#[napi(js_name = "aiEnvOnce")]
pub fn ai_env_once(input: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::ai_env_once(input)?;
        crate::js::to_json(&out)
    })
}

/// `loadAiConfigOnce`.
#[napi(js_name = "loadAiConfigOnce")]
pub fn load_ai_config_once(input: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::load_ai_config_once(input)?;
        crate::js::to_json(&out)
    })
}

/// `saveAiConfigOnce`.
#[napi(js_name = "saveAiConfigOnce")]
pub fn save_ai_config_once(input: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::save_ai_config_once(input)?;
        crate::js::to_json(&out)
    })
}

/// `testAiProviderOnce`.
#[napi(js_name = "testAiProviderOnce")]
pub async fn test_ai_provider_once(input: String) -> napi::Result<String> {
    crate::run_async(async move {
        let out = port::test_ai_provider_once(input).await?;
        crate::js::to_json(&out)
    })
    .await
}

// ---- the binary wire ------------------------------------------------------------------------

type WireBuffers = (
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint32Array,
);

thread_local! {
    static WIRE: std::cell::RefCell<Option<WireBuffers>> = const { std::cell::RefCell::new(None) };
    static PENDING: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static SCRATCH: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Registers the argument, result and argument-length buffers `index.cjs` uses.
#[napi(js_name = "rustAnythingWireInit")]
pub fn rust_anything_wire_init(
    input: napi::bindgen_prelude::Uint8Array,
    output: napi::bindgen_prelude::Uint8Array,
    mut len: napi::bindgen_prelude::Uint32Array,
) {
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        if let Some((_, _, old)) = w.as_mut() {
            // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
            let old = unsafe { old.as_mut() };
            if let Some(owner) = old.get_mut(1) {
                *owner = 0;
            }
        }
        // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
        if let Some(owner) = unsafe { len.as_mut() }.get_mut(1) {
            *owner = 1;
        }
        *w = Some((input, output, len));
    });
}

/// Copies a result that did not fit into the (now larger) result buffer.
#[napi(js_name = "rustAnythingWireFlush")]
pub fn rust_anything_wire_flush() -> f64 {
    let bytes = PENDING.with(|p| std::mem::take(&mut *p.borrow_mut()));
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        let Some((_, output, _)) = w.as_mut() else {
            return -1.0;
        };
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = bytes.len().min(out.len());
        out[..n].copy_from_slice(&bytes[..n]);
        n as f64
    })
}

/// Reads the argument bytes (`wLen[0]` of them), runs `f`, and writes its result; a negative
/// return is the size of a result that did not fit, kept for `rustAnythingWireFlush`.
fn wire_io(
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> napi::Result<f64> {
    WIRE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some((input, output, len)) = guard.as_mut() else {
            return Err(napi::Error::from_reason(
                "rust-anything: the wire buffers are not registered",
            ));
        };
        let len = (len.first().copied().unwrap_or(0) as usize).min(input.len());
        let mut w = wire::Writer(SCRATCH.with(|s| std::mem::take(&mut *s.borrow_mut())));
        w.0.clear();
        let result = run(|| f(&mut wire::Reader::new(&input[..len]), &mut w));
        let keep = |w: wire::Writer| SCRATCH.with(|s| *s.borrow_mut() = w.0);
        match result {
            // A result of another shape than the TS type: JS runs the call through JSON.
            Err(e) if e.reason.starts_with(wire::MISMATCH) => {
                keep(w);
                return Ok(f64::NAN);
            }
            Err(e) => {
                keep(w);
                let mut m = wire::Writer::default();
                m.string16(&e.reason);
                // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
                let out = unsafe { output.as_mut() };
                if m.0.len() > out.len() {
                    return Err(e);
                }
                out[..m.0.len()].copy_from_slice(&m.0);
                return Ok(f64::INFINITY);
            }
            Ok(()) => {}
        }
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = w.0.len();
        if n > out.len() {
            PENDING.with(|p| *p.borrow_mut() = w.0);
            return Ok(-(n as f64));
        }
        out[..n].copy_from_slice(&w.0);
        keep(w);
        Ok(n as f64)
    })
}

static S_IS_ALLOWED_AI_BASE_URL_0: wire::Schema = wire::Schema::Dyn;

/// `isAllowedAiBaseUrl` over the binary wire.
#[napi(js_name = "isAllowedAiBaseUrlWire")]
pub fn is_allowed_ai_base_url_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let value: serde_json::Value = wire::read_value(r, &S_IS_ALLOWED_AI_BASE_URL_0)?;
        let out = &port::is_allowed_ai_base_url(value)?;
        w.bool(*out);
        Ok(())
    })
}

static S_SANITIZE_AI_BASE_URL_0: wire::Schema = wire::Schema::Dyn;
static S_SANITIZE_AI_BASE_URL_OUT: wire::Schema = wire::Schema::Str16;

/// `sanitizeAiBaseUrl` over the binary wire.
#[napi(js_name = "sanitizeAiBaseUrlWire")]
pub fn sanitize_ai_base_url_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let value: serde_json::Value = wire::read_value(r, &S_SANITIZE_AI_BASE_URL_0)?;
        let out = &port::sanitize_ai_base_url(value)?;
        wire::write_value(w, out, &S_SANITIZE_AI_BASE_URL_OUT)?;
        Ok(())
    })
}

static S_AI_ENV_0: wire::Schema = wire::Schema::Dyn;
static S_AI_ENV_1: wire::Schema = wire::Schema::Dyn;
static S_AI_ENV_OUT: wire::Schema = wire::Schema::Map16(&wire::Schema::Str16);

/// `aiEnv` over the binary wire.
#[napi(js_name = "aiEnvWire")]
pub fn ai_env_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let config: serde_json::Value = wire::read_value(r, &S_AI_ENV_0)?;
        let api_key: serde_json::Value = wire::read_value(r, &S_AI_ENV_1)?;
        let out = &port::ai_env(config, api_key)?;
        wire::write_value(w, out, &S_AI_ENV_OUT)?;
        Ok(())
    })
}

static S_DEFAULT_AI_CONFIG_OUT: wire::Schema = wire::Schema::Obj(&[
    ("provider", wire::Schema::Str16),
    ("model", wire::Schema::Str16),
    ("baseUrl", wire::Schema::Str16),
    ("temperature", wire::Schema::Num),
    ("maxTokens", wire::Schema::Num),
]);

/// `defaultAiConfig` over the binary wire.
#[napi(js_name = "defaultAiConfigWire")]
pub fn default_ai_config_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::default_ai_config()?;
        wire::write_value(w, out, &S_DEFAULT_AI_CONFIG_OUT)?;
        Ok(())
    })
}

/// `openAiBaseUrl` over the binary wire.
#[napi(js_name = "openAiBaseUrlWire")]
pub fn open_ai_base_url_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::open_ai_base_url()?;
        w.string16(out);
        Ok(())
    })
}

static S_AI_ENV_ONCE_OUT: wire::Schema = wire::Schema::Map16(&wire::Schema::Str16);

/// `aiEnvOnce` over the binary wire.
#[napi(js_name = "aiEnvOnceWire")]
pub fn ai_env_once_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let input: String = r.string16()?;
        let out = &port::ai_env_once(input)?;
        wire::write_value(w, out, &S_AI_ENV_ONCE_OUT)?;
        Ok(())
    })
}

static S_LOAD_AI_CONFIG_ONCE_OUT: wire::Schema = wire::Schema::Map16(&wire::Schema::Dyn);

/// `loadAiConfigOnce` over the binary wire.
#[napi(js_name = "loadAiConfigOnceWire")]
pub fn load_ai_config_once_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let input: String = r.string16()?;
        let out = &port::load_ai_config_once(input)?;
        wire::write_value(w, out, &S_LOAD_AI_CONFIG_ONCE_OUT)?;
        Ok(())
    })
}

static S_SAVE_AI_CONFIG_ONCE_OUT: wire::Schema = wire::Schema::Map16(&wire::Schema::Dyn);

/// `saveAiConfigOnce` over the binary wire.
#[napi(js_name = "saveAiConfigOnceWire")]
pub fn save_ai_config_once_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let input: String = r.string16()?;
        let out = &port::save_ai_config_once(input)?;
        wire::write_value(w, out, &S_SAVE_AI_CONFIG_ONCE_OUT)?;
        Ok(())
    })
}
