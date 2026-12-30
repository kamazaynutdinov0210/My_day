//! Rust side of `apps/desktop/src/secure-config.ts` (desktop main-process core, ADR-007; wired into
//! the Tauri core in wave 11, ADR-019).
//!
//! The logic is the gated port `rust/secure-config-rs/src/port.rs`, compiled in here as-is:
//! `load_or_create_secure_secrets`, `save_secure_secrets` and `mask` (`maskApiKey`), generic over
//! `port::Effects`. This file gives them the real effects:
//! - `settings/secure-config.json` and `settings/local-secrets.json` through the same Node-like
//!   file access as `ai_config` (`fs_error`, `write_like_node`). A read opens, then reads, as Node
//!   does: a folder gives `EISDIR: illegal operation on a directory, read`, and an error in the
//!   read itself (a locked range: `EBUSY`) has syscall `read` and no path.
//! - The keystore is Electron's `safeStorage` on Windows, which is Chromium's OSCrypt, so that the
//!   files the Electron app wrote stay readable (ADR-007). A 256-bit key is kept in
//!   `<userData>\Local State` under `os_crypt.encrypted_key`: base64 of `DPAPI` followed by the key
//!   sealed with `CryptProtectData` (current Windows user). `encryptString` gives `v10`, a random
//!   12-byte nonce, then AES-256-GCM of the UTF-8 text (no associated data) with its 16-byte tag.
//!   `decryptString` opens `v10` data with the key and passes anything else to
//!   `CryptUnprotectData` (Chromium's data from before version 80). `isEncryptionAvailable` is
//!   true once the key is in hand, settled as Electron 45 does at startup (`os_crypt_key`: a
//!   missing or unparseable `Local State` gets a new key, the unparseable file kept as
//!   `Local State.bad`; a malformed stored key means no keystore; a key DPAPI cannot open is
//!   replaced). `Local State` is written to a file beside it and moved over it. All of this was
//!   checked against Electron 45.7.0 (the shipped version): it opens what Rust seals, Rust opens
//!   what it seals, it reads a key Rust made, and it settles each damaged `Local State` above the
//!   same way. `userData` is the Electron app's `app.getPath('userData')`:
//!   `%APPDATA%\@my-day\desktop` (every packaged build's `package.json` names the app
//!   `@my-day/desktop` and has no `productName`, so `electron-builder.yml`'s `My Day` is not used).
//! - `randomBytes(32).toString('hex')` from the OS generator (`ring::rand::SystemRandom`), and
//!   `console.error` as a line on standard error (a write error ignored, as Node does).
//!
//! Differences from the original:
//! - When `Local State`'s root or its `os_crypt` is not a JSON object, Electron makes a key it
//!   cannot store and uses it for that run only: whatever it seals is unreadable at the next start,
//!   and it overwrites `secure-config.json` with it. Here the keystore is unavailable instead (the
//!   plaintext fallback, no AI key), which leaves the old `secure-config.json` readable once
//!   `Local State` is repaired (ADR-034, accepted by the user). A `Local State` that cannot be
//!   read for another reason (access denied) also means no keystore here.
//! - Electron's key is per process; here per `Live`, read from `Local State` again by each one.
//!   Callers must hold the single-instance lock (`main.ts`'s `requestSingleInstanceLock`): two
//!   processes making a key at once would each store theirs, and one would lose.
//! - `JSON.stringify` with an indent (the plaintext fallback) throws `RangeError` from a nesting
//!   depth of 3884, Electron 45's limit; the recording ran on Node 26, whose limit is lower, and
//!   records only depths far from both.
//! - A thrown fs error has `code`, `syscall` and `message`, not Node's `errno` and `path`.
//! - The error texts of a failed `encryptString` / `decryptString` are Electron's base messages;
//!   `decryptString`'s never reaches the caller (the original swallows it), and `encryptString`
//!   fails only when the OS generator or the AES key does. `randomBytes` failing would throw in
//!   Node; the OS generator does not fail on supported Windows, so here it would panic.
//! - Off Windows there is no keystore (Electron would use the Keychain or libsecret).

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "called by the Tauri core at startup, on a data-folder switch and by the `ai:*` commands (wave 11)"
    )
)]

#[path = "../../../secure-config-rs/src/port.rs"]
#[allow(
    dead_code,
    reason = "the gated port; its bridge-only scenario code is unused here"
)]
pub mod port;

use super::ai_config::{fs_error, port::FsError as AiFsError, write_like_node};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use port::{Effects, File, FsError, Js, Thrown};
use ring::aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const V10: &[u8] = b"v10";
const DPAPI_PREFIX: &[u8] = b"DPAPI";
const ENCRYPT_FAILED: &str =
    "Error while encrypting the text provided to safeStorage.encryptString.";
const DECRYPT_FAILED: &str =
    "Error while decrypting the ciphertext provided to safeStorage.decryptString.";

/// The real files, keystore, random generator and standard error.
pub struct Live {
    settings_dir: PathBuf,
    local_state: PathBuf,
    key: OnceLock<Option<[u8; 32]>>,
    rng: SystemRandom,
}

impl Live {
    /// Effects on `paths.settingsDir` and the Electron app's `userData` folder.
    pub fn new(settings_dir: PathBuf, user_data_dir: &Path) -> Self {
        Live {
            settings_dir,
            local_state: user_data_dir.join("Local State"),
            key: OnceLock::new(),
            rng: SystemRandom::new(),
        }
    }

    fn path(&self, file: File) -> PathBuf {
        self.settings_dir.join(match file {
            File::Secure => "secure-config.json",
            File::Fallback => "local-secrets.json",
        })
    }

    fn key(&self) -> Option<&[u8; 32]> {
        self.key
            .get_or_init(|| os_crypt_key(&self.local_state, &self.rng))
            .as_ref()
    }
}

/// OSCrypt's key as Electron 45 settles it at startup (each rule checked on Electron 45.7.0):
/// - no `Local State`, or one that is not JSON (an empty file too; a UTF-8 BOM is fine): a file
///   is moved to `Local State.bad`, and a new key is made and stored;
/// - `os_crypt.encrypted_key` that is not a string, not base64, or without the `DPAPI` prefix:
///   no keystore;
/// - a stored key that DPAPI cannot open (another Windows user or machine): a new key replaces it;
/// - otherwise the stored key.
fn os_crypt_key(local_state: &Path, rng: &SystemRandom) -> Option<[u8; 32]> {
    let mut state = match std::fs::read(local_state) {
        Ok(bytes) => {
            let text = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
            match serde_json::from_slice::<Value>(text) {
                Ok(state) => state,
                Err(_) => {
                    let bad = local_state.with_file_name("Local State.bad");
                    std::fs::rename(local_state, bad).ok()?;
                    json!({})
                }
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(_) => return None,
    };
    if let Some(stored) = state.pointer("/os_crypt/encrypted_key") {
        let sealed = STANDARD.decode(stored.as_str()?).ok()?;
        if let Some(key) = dpapi::unprotect(sealed.strip_prefix(DPAPI_PREFIX)?) {
            return key.try_into().ok();
        }
    }
    // A root or `os_crypt` that is not an object cannot hold the key: Electron then keeps a new
    // key in memory only, here there is no keystore (see the module docs).
    let os_crypt = state
        .as_object_mut()?
        .entry("os_crypt")
        .or_insert(json!({}))
        .as_object_mut()?;
    let mut key = [0u8; 32];
    rng.fill(&mut key).ok()?;
    let sealed = [DPAPI_PREFIX, &dpapi::protect(&key)?].concat();
    os_crypt.insert("encrypted_key".into(), STANDARD.encode(sealed).into());
    // Written beside it, then moved over it, as Chromium writes its prefs: never half a file.
    std::fs::create_dir_all(local_state.parent()?).ok()?;
    let temp = local_state.with_file_name("Local State~new");
    std::fs::write(&temp, serde_json::to_vec(&state).ok()?).ok()?;
    std::fs::rename(&temp, local_state).ok()?;
    Some(key)
}

/// `v10` data after its prefix: the nonce, then the ciphertext and tag.
fn open_v10(key: Option<&[u8; 32]>, data: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = data.split_at_checked(NONCE_LEN)?;
    let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key?).ok()?);
    let nonce = Nonce::try_assume_unique_for_key(nonce).ok()?;
    let mut buffer = sealed.to_vec();
    Some(
        key.open_in_place(nonce, Aad::empty(), &mut buffer)
            .ok()?
            .to_vec(),
    )
}

#[cfg(windows)]
mod dpapi {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CryptProtectData, CryptUnprotectData,
    };

    static NO_DESCRIPTION: [u16; 1] = [0];

    /// Runs one DPAPI call on `input` and takes the bytes it returns.
    fn call(
        input: &[u8],
        f: impl FnOnce(*const CRYPT_INTEGER_BLOB, *mut CRYPT_INTEGER_BLOB) -> i32,
    ) -> Option<Vec<u8>> {
        let blob_in = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(input.len()).ok()?,
            pbData: input.as_ptr().cast_mut(),
        };
        let mut out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: null_mut(),
        };
        if f(&blob_in, &mut out) == 0 {
            return None;
        }
        if out.pbData.is_null() {
            return Some(Vec::new());
        }
        // SAFETY: on success DPAPI returns `cbData` readable bytes at the non-null `pbData`,
        // allocated with `LocalAlloc`; they are copied here before the one `LocalFree` below.
        let bytes = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize) }.to_vec();
        // SAFETY: `pbData` came from DPAPI's `LocalAlloc` and is freed once, after the copy.
        unsafe { LocalFree(out.pbData.cast()) };
        Some(bytes)
    }

    /// `CryptProtectData` for the current user, as Chromium calls it.
    pub(super) fn protect(data: &[u8]) -> Option<Vec<u8>> {
        // SAFETY: the input blob points at `data`, which outlives the call and is only read; the
        // description is a NUL-terminated wide string; entropy, reserved and prompt are null, as
        // the API allows; the output blob is written by the call.
        call(data, |i, o| unsafe {
            CryptProtectData(i, NO_DESCRIPTION.as_ptr(), null(), null(), null(), 0, o)
        })
    }

    /// `CryptUnprotectData`, without asking for the description.
    pub(super) fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
        // SAFETY: as in `protect`; a null description pointer asks for no description.
        call(data, |i, o| unsafe {
            CryptUnprotectData(i, null_mut(), null(), null(), null(), 0, o)
        })
    }
}

#[cfg(not(windows))]
mod dpapi {
    //! No DPAPI: the keystore is unavailable, as `safeStorage` is without a keyring.
    pub(super) fn protect(_: &[u8]) -> Option<Vec<u8>> {
        None
    }
    pub(super) fn unprotect(_: &[u8]) -> Option<Vec<u8>> {
        None
    }
}

fn convert(e: AiFsError) -> FsError {
    FsError {
        code: e.code,
        syscall: e.syscall,
        message: e.message,
    }
}

impl Effects for Live {
    fn exists(&self, file: File) -> bool {
        self.path(file).exists()
    }

    fn read(&self, file: File) -> Result<Vec<u8>, FsError> {
        let path = self.path(file);
        if path.is_dir() {
            return Err(FsError {
                code: "EISDIR".into(),
                syscall: "read".into(),
                message: "EISDIR: illegal operation on a directory, read".into(),
            });
        }
        // Node opens, then reads: an error in the read (a locked range) has no path.
        use std::io::Read;
        let mut file =
            std::fs::File::open(&path).map_err(|e| convert(fs_error(&e, &path, "open")))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)
            .map_err(|e| convert(fs_error(&e, &path, "read")))?;
        Ok(bytes)
    }

    fn write(&self, file: File, text: &str) -> Result<(), FsError> {
        write_like_node(&self.path(file), text.as_bytes()).map_err(convert)
    }

    fn keystore(&self) -> bool {
        self.key().is_some()
    }

    fn encrypt(&self, text: &str) -> Result<Vec<u8>, String> {
        let failed = |_| ENCRYPT_FAILED.to_string();
        let key = self.key().ok_or(ENCRYPT_FAILED)?;
        let mut nonce = [0u8; NONCE_LEN];
        self.rng.fill(&mut nonce).map_err(failed)?;
        let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).map_err(failed)?);
        let mut data = text.as_bytes().to_vec();
        key.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::empty(), &mut data)
            .map_err(failed)?;
        Ok([V10, &nonce, &data].concat())
    }

    fn decrypt(&self, bytes: &[u8]) -> Result<String, String> {
        let plain = match bytes.strip_prefix(V10) {
            Some(data) => open_v10(self.key(), data),
            None => dpapi::unprotect(bytes),
        };
        // `decryptString` gives the bytes as a UTF-8 string, bad sequences replaced.
        Ok(String::from_utf8_lossy(&plain.ok_or(DECRYPT_FAILED)?).into_owned())
    }

    fn random_hex(&self) -> String {
        let mut bytes = [0u8; 32];
        // The OS generator does not fail on supported Windows (`ProcessPrng`); `randomBytes`
        // would throw where it did.
        self.rng.fill(&mut bytes).expect("the OS random generator");
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn warn(&self, line: &str) {
        // `console.error` ignores a closed or broken standard error.
        use std::io::Write;
        let _ = writeln!(std::io::stderr(), "{line}");
    }
}

/// `loadOrCreateSecureSecrets(paths)`.
pub(crate) fn load_or_create(live: &Live) -> Result<Js, Thrown> {
    port::load_or_create_secure_secrets(live)
}

/// `maskApiKey(key)`, on UTF-16 code units as in the original.
pub(crate) fn mask_api_key(key: &[u16]) -> Vec<u16> {
    port::mask(key)
}

/// `saveSecureSecrets(paths, secrets)`.
pub(crate) fn save(live: &Live, secrets: &Js) -> Result<(), Thrown> {
    port::save_secure_secrets(live, secrets)
}

#[cfg(test)]
mod tests {
    use super::*;
    use port::units;

    fn dirs(root: &tempfile::TempDir) -> (PathBuf, PathBuf) {
        let settings = root.path().join("settings");
        std::fs::create_dir(&settings).expect("settings dir");
        (settings, root.path().join("userData"))
    }

    fn secret(secrets: &Js, key: &str) -> String {
        match secrets {
            Js::Obj(fields) => fields
                .iter()
                .find(|(k, _)| *k == units(key))
                .map(|(_, v)| match v {
                    Js::Str(s) => String::from_utf16_lossy(s),
                    other => format!("{other:?}"),
                })
                .unwrap_or_default(),
            _ => String::new(),
        }
    }

    #[test]
    fn fallback_store_matches_the_gated_scenario_run() {
        let root = tempfile::tempdir().expect("temp dir");
        let (settings, user_data) = dirs(&root);
        // A folder in `Local State`'s place leaves the keystore unavailable.
        std::fs::create_dir_all(user_data.join("Local State")).expect("folder");
        let live = Live::new(settings.clone(), &user_data);
        assert!(!live.keystore());
        assert_eq!(mask_api_key(&units("sk-abcdef")), units("••••••••cdef"));
        let fallback = settings.join("local-secrets.json");
        for text in [
            r#"{"csrfSecret":"c","totpEncryptionKey":"t","aiApiKey":"old","x":[1]}"#,
            r#"{"csrfSecret":5,"totpEncryptionKey":"t"}"#,
        ] {
            std::fs::write(&fallback, text).expect("fallback");
            let loaded = load_or_create(&live).expect("loaded");
            let scenario =
                json!({"keystore": "unavailable", "fallback": {"text": text}, "call": "load"});
            let gated = port::secure_config_once(scenario.to_string()).expect("gated");
            assert_eq!(port_value(&loaded), gated["result"], "{text}");
            let written = STANDARD.encode(std::fs::read(&fallback).expect("written"));
            assert_eq!(json!({ "base64": written }), gated["fallback"], "{text}");
        }
        let refused = save(&live, &load_or_create(&live).expect("loaded"));
        assert_eq!(refused, Ok(()));
        let with_key = Js::Obj(vec![(units("aiApiKey"), Js::Str(units("sk")))]);
        assert!(
            matches!(save(&live, &with_key), Err(Thrown::Error(m)) if m.starts_with("Refusing"))
        );
        std::fs::remove_file(&fallback).expect("remove");
        std::fs::create_dir(&fallback).expect("a folder in the file's place");
        let err = load_or_create(&live).expect_err("a folder");
        let gated = port::secure_config_once(
            json!({"keystore": "unavailable", "fallback": {"directory": true}, "call": "load"})
                .to_string(),
        )
        .expect("gated");
        assert!(
            matches!(&err, Thrown::Fs(f) if json!(f.message) == gated["error"]["message"]),
            "{err:?}"
        );
    }

    fn port_value(secrets: &Js) -> Value {
        let Js::Obj(fields) = secrets else {
            return Value::Null;
        };
        fields
            .iter()
            .map(|(k, v)| {
                let value = match v {
                    Js::Str(s) => Value::from(String::from_utf16_lossy(s)),
                    Js::Num(n) => crate::js::number(*n),
                    _ => Value::Null,
                };
                (String::from_utf16_lossy(k), value)
            })
            .collect()
    }

    #[cfg(windows)]
    #[test]
    fn safe_storage_round_trip_and_legacy_dpapi() {
        let root = tempfile::tempdir().expect("temp dir");
        let (settings, user_data) = dirs(&root);
        let live = Live::new(settings.clone(), &user_data);
        let created = load_or_create(&live).expect("created");
        assert_eq!(secret(&created, "csrfSecret").len(), 64);
        assert_eq!(secret(&created, "aiApiKey"), "");
        let state: Value =
            serde_json::from_slice(&std::fs::read(user_data.join("Local State")).expect("state"))
                .expect("json");
        let sealed = STANDARD
            .decode(state["os_crypt"]["encrypted_key"].as_str().expect("key"))
            .expect("base64");
        assert!(sealed.starts_with(DPAPI_PREFIX));
        let file: Value = serde_json::from_slice(
            &std::fs::read(settings.join("secure-config.json")).expect("file"),
        )
        .expect("json");
        assert_eq!(file["encryption"], "safeStorage");
        let payload = STANDARD
            .decode(file["payload"].as_str().expect("payload"))
            .expect("base64");
        let plain = port::json_stringify(&created, 0).expect("stringify");
        assert!(payload.starts_with(V10));
        assert_eq!(payload.len(), 3 + NONCE_LEN + plain.len() + 16);
        // A new process reads the same key back from `Local State`.
        let again = Live::new(settings.clone(), &user_data);
        let loaded = load_or_create(&again).expect("loaded");
        for key in ["csrfSecret", "totpEncryptionKey", "aiApiKey"] {
            assert_eq!(secret(&loaded, key), secret(&created, key), "{key}");
        }
        // Data from before Chromium 80 is plain DPAPI.
        let legacy =
            dpapi::protect(br#"{"csrfSecret":"a","totpEncryptionKey":"b"}"#).expect("dpapi");
        let text = format!(
            "{{\"version\":1,\"encryption\":\"safeStorage\",\"payload\":\"{}\"}}",
            STANDARD.encode(legacy)
        );
        std::fs::write(settings.join("secure-config.json"), text).expect("legacy");
        let loaded = load_or_create(&again).expect("legacy loaded");
        assert_eq!(
            port_value(&loaded),
            json!({"aiApiKey": "", "csrfSecret": "a", "totpEncryptionKey": "b"})
        );
    }

    #[cfg(windows)]
    #[test]
    fn local_state_is_settled_as_electron_45_does() {
        let root = tempfile::tempdir().expect("temp dir");
        let (settings, user_data) = dirs(&root);
        let state = user_data.join("Local State");
        let live = || Live::new(settings.clone(), &user_data);
        let reset = |text: &[u8]| {
            let _ = std::fs::remove_file(user_data.join("Local State.bad"));
            std::fs::create_dir_all(&user_data).expect("userData");
            std::fs::write(&state, text).expect("Local State");
        };
        let key_text = || std::fs::read_to_string(&state).expect("state");
        for text in [&b"not json"[..], b""] {
            reset(text);
            assert!(live().keystore(), "{text:?}");
            assert_eq!(
                std::fs::read(user_data.join("Local State.bad")).expect("bad"),
                text
            );
            assert!(key_text().contains("encrypted_key"));
        }
        let good = key_text();
        let sealed = live().encrypt("x").expect("sealed");
        reset(format!("\u{feff}{good}").as_bytes());
        assert_eq!(live().decrypt(&sealed).as_deref(), Ok("x"));
        let garbage = STANDARD.encode([&b"DPAPI"[..], &[7; 40]].concat());
        reset(
            json!({"os_crypt": {"encrypted_key": garbage}})
                .to_string()
                .as_bytes(),
        );
        assert!(live().keystore());
        assert!(
            !key_text().contains(&garbage),
            "a key DPAPI cannot open is replaced"
        );
        for text in [
            json!({"os_crypt": {"encrypted_key": 5}}),
            json!({"os_crypt": {"encrypted_key": "!!!"}}),
            json!({"os_crypt": {"encrypted_key": ""}}),
            json!({"os_crypt": {"encrypted_key": STANDARD.encode([b'X'; 40])}}),
            json!({"os_crypt": 5}),
            json!([]),
        ] {
            reset(text.to_string().as_bytes());
            assert!(!live().keystore(), "{text}");
            assert_eq!(key_text(), text.to_string(), "left as it was");
        }
    }

    /// ADR-034: Electron would overwrite `secure-config.json` here and lose the secrets.
    #[cfg(windows)]
    #[test]
    fn a_damaged_local_state_keeps_the_saved_secrets() {
        let root = tempfile::tempdir().expect("temp dir");
        let (settings, user_data) = dirs(&root);
        let state = user_data.join("Local State");
        let config = settings.join("secure-config.json");
        let live = || Live::new(settings.clone(), &user_data);
        let created = load_or_create(&live()).expect("created");
        let good = std::fs::read(&state).expect("state");
        let saved = std::fs::read(&config).expect("config");
        for damaged in ["[]", r#"{"os_crypt":5}"#] {
            std::fs::write(&state, damaged).expect("damage");
            let other = load_or_create(&live()).expect("fallback");
            assert_ne!(secret(&other, "csrfSecret"), secret(&created, "csrfSecret"));
            assert!(settings.join("local-secrets.json").exists(), "{damaged}");
            assert_eq!(std::fs::read(&config).expect("config"), saved, "{damaged}");
            std::fs::write(&state, &good).expect("repair");
            let repaired = load_or_create(&live()).expect("repaired");
            for key in ["csrfSecret", "totpEncryptionKey", "aiApiKey"] {
                assert_eq!(secret(&repaired, key), secret(&created, key), "{key}");
            }
        }
    }

    #[test]
    fn deep_values_do_not_overflow_the_stack() {
        let root = tempfile::tempdir().expect("temp dir");
        let (settings, user_data) = dirs(&root);
        std::fs::create_dir_all(user_data.join("Local State")).expect("no keystore");
        let live = Live::new(settings.clone(), &user_data);
        let deep = |d: usize| format!("{}{}", "[".repeat(d), "]".repeat(d));
        let text = format!(
            r#"{{"csrfSecret":{},"totpEncryptionKey":"t"}}"#,
            deep(10_000)
        );
        std::fs::write(settings.join("local-secrets.json"), &text).expect("fallback");
        let range = Thrown::Range("Maximum call stack size exceeded".into());
        assert_eq!(load_or_create(&live), Err(range));
        let kept = std::fs::read_to_string(settings.join("local-secrets.json")).expect("kept");
        assert_eq!(kept, text);
        #[cfg(windows)]
        {
            let user_data = root.path().join("userData2");
            let live = Live::new(settings.clone(), &user_data);
            let payload = format!(r#"{{"csrfSecret":{}}}"#, deep(100_000));
            let sealed = STANDARD.encode(live.encrypt(&payload).expect("sealed"));
            let file = json!({"version": 1, "encryption": "safeStorage", "payload": sealed});
            std::fs::write(settings.join("secure-config.json"), file.to_string()).expect("file");
            let loaded = load_or_create(&live).expect("loaded");
            assert!(matches!(&loaded, Js::Obj(f) if matches!(f[1].1, Js::Arr(_))));
        }
    }

    /// Two-way check against Electron's own `safeStorage`, run by hand:
    /// `SECURE_CONFIG_PROBE=<dir> cargo test -- --ignored electron`, where `<dir>` holds the
    /// probe app's `userData` and the `probe.json` it wrote (`enc`: base64 of
    /// `safeStorage.encryptString(text)`). Writes `rust.b64` for the probe to decrypt on its next
    /// run. Without `probe.json` (a fresh `<dir>`) it only writes `rust.b64`, making the key in
    /// `Local State`, which the probe must then read.
    #[cfg(windows)]
    #[test]
    #[ignore = "needs a run of the Electron probe app"]
    fn electron_safe_storage_interoperates() {
        let dir = PathBuf::from(std::env::var("SECURE_CONFIG_PROBE").expect("SECURE_CONFIG_PROBE"));
        let live = Live::new(dir.join("settings"), &dir.join("userData"));
        if let Ok(bytes) = std::fs::read(dir.join("probe.json")) {
            let probe: Value = serde_json::from_slice(&bytes).expect("json");
            let enc = STANDARD
                .decode(probe["enc"].as_str().expect("enc"))
                .expect("base64");
            assert_eq!(
                live.decrypt(&enc).expect("decrypted"),
                probe["text"].as_str().expect("text")
            );
        }
        let ours = live.encrypt("from rust: ключ 😀").expect("encrypted");
        std::fs::write(dir.join("rust.b64"), STANDARD.encode(ours)).expect("written");
    }
}
