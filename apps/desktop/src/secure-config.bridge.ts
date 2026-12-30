import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DataPaths } from './data-dir';
import type * as SecureConfig from './secure-config';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `secure-config.ts`). Not imported by the app;
 * delete it with the bridge at cut-over.
 *
 * Each call runs one scenario on real temporary files with the Electron keystore replaced, as in
 * `test/secure-config.test.ts`: `safeStorage` is a fake whose `encryptString(s)` is the bytes
 * `fake-safeStorage:` + UTF-8 of `s`, and whose `decryptString` gives them back or throws for any
 * other bytes. `randomBytes(n)` gives `n` bytes of 1 on its first call in a scenario, 2 on the
 * second, and so on. `console.error` lines are returned in `logs`.
 *
 * Scenario (JSON): `{ keystore: 'available' | 'unavailable', settings?: 'present' | 'missing',
 * secure?: File, fallback?: File, call: 'load' } | { ..., call: 'save', secrets: { csrfSecret,
 * totpEncryptionKey, aiApiKey } }` (strings), where `File` is `{ text }`, `{ base64 }` or
 * `{ directory: true }`. Result: `{ result } | { error: { name, message, code?, syscall? } }`
 * plus `logs` and what `secure-config.json` and `local-secrets.json` hold afterwards. The
 * temporary folder is shown as `<settingsDir>` in messages.
 */

type File = { text: string } | { base64: string } | { directory: true };

interface Scenario {
  keystore: 'available' | 'unavailable';
  settings?: 'present' | 'missing';
  secure?: File;
  fallback?: File;
  call: 'load' | 'save';
  secrets?: SecureConfig.SecureSecrets;
}

const PREFIX = Buffer.from('fake-safeStorage:', 'utf8');
const state = { available: false, randomCalls: 0 };

const safeStorage = {
  isEncryptionAvailable: () => state.available,
  encryptString: (value: string) => Buffer.concat([PREFIX, Buffer.from(value, 'utf8')]),
  decryptString: (buf: Buffer) => {
    if (!buf.subarray(0, PREFIX.length).equals(PREFIX)) {
      throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');
    }
    return buf.subarray(PREFIX.length).toString('utf8');
  },
};

// `electron` outside Electron is only the binary's path: put the fake keystore in its place.
// A `createRequire` require: the one a module loaded through ESM gets has no cache.
const req = createRequire(__filename);
const electronId = req.resolve('electron');
req.cache[electronId] = { id: electronId, filename: electronId, loaded: true, exports: { safeStorage } } as NodeJS.Module;
const crypto = req('node:crypto') as typeof import('node:crypto');
const { loadOrCreateSecureSecrets, saveSecureSecrets, maskApiKey: mask } = req('./secure-config') as typeof SecureConfig;

function fail(): never {
  throw new TypeError('invalid scenario');
}

function isFile(value: unknown): value is File {
  if (typeof value !== 'object' || value === null) return false;
  const keys = Object.keys(value);
  const v = value as Record<string, unknown>;
  if (keys.length !== 1) return false;
  return typeof v.text === 'string' || typeof v.base64 === 'string' || v.directory === true;
}

function parse(input: string): Scenario {
  let s: Scenario;
  try {
    s = JSON.parse(input) as Scenario;
  } catch {
    return fail();
  }
  if (typeof s !== 'object' || s === null || Array.isArray(s)) fail();
  const allowed = ['keystore', 'settings', 'secure', 'fallback', 'call', 'secrets'];
  if (!Object.keys(s).every((k) => allowed.includes(k))) fail();
  if (s.keystore !== 'available' && s.keystore !== 'unavailable') fail();
  if (s.settings !== undefined && s.settings !== 'present' && s.settings !== 'missing') fail();
  if (s.secure !== undefined && !isFile(s.secure)) fail();
  if (s.fallback !== undefined && !isFile(s.fallback)) fail();
  if (s.settings === 'missing' && (s.secure !== undefined || s.fallback !== undefined)) fail();
  if (s.call === 'load') {
    if (s.secrets !== undefined) fail();
  } else if (s.call === 'save') {
    const x = s.secrets as unknown as Record<string, unknown> | undefined;
    if (typeof x !== 'object' || x === null || Object.keys(x).length !== 3) fail();
    if (!['csrfSecret', 'totpEncryptionKey', 'aiApiKey'].every((k) => typeof x[k] === 'string')) fail();
  } else {
    fail();
  }
  return s;
}

function place(file: string, spec: File | undefined): void {
  if (spec === undefined) return;
  if ('directory' in spec) mkdirSync(file);
  else if ('text' in spec) writeFileSync(file, spec.text, 'utf8');
  else writeFileSync(file, Buffer.from(spec.base64, 'base64'));
}

function snapshot(file: string): unknown {
  try {
    if (statSync(file).isDirectory()) return { directory: true };
  } catch {
    return { none: true };
  }
  return { base64: readFileSync(file).toString('base64') };
}

/** One `loadOrCreateSecureSecrets` or `saveSecureSecrets` call on a scenario. */
export function secureConfigOnce(input: string): unknown {
  const s = parse(input);
  const root = mkdtempSync(path.join(tmpdir(), 'myday-secure-bridge-'));
  const settingsDir = path.join(root, 'settings');
  const paths = { settingsDir, secureConfigFile: path.join(settingsDir, 'secure-config.json') } as DataPaths;
  const fallbackFile = path.join(settingsDir, 'local-secrets.json');
  const logs: string[] = [];
  const realRandom = crypto.randomBytes;
  const realError = console.error;
  const hide = (text: string) => text.split(settingsDir).join('<settingsDir>');
  try {
    if (s.settings !== 'missing') mkdirSync(settingsDir);
    place(paths.secureConfigFile, s.secure);
    place(fallbackFile, s.fallback);
    state.available = s.keystore === 'available';
    state.randomCalls = 0;
    (crypto as { randomBytes: unknown }).randomBytes = (n: number) => Buffer.alloc(n, ++state.randomCalls);
    console.error = (...args: unknown[]) => void logs.push(args.map(String).join(' '));
    let outcome: Record<string, unknown>;
    try {
      const result =
        s.call === 'load' ? loadOrCreateSecureSecrets(paths) : saveSecureSecrets(paths, s.secrets as SecureConfig.SecureSecrets);
      outcome = { result: result === undefined ? null : result };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      const error: Record<string, unknown> = { name: err.name, message: hide(String(err.message)) };
      if (err.code !== undefined) error.code = err.code;
      if (err.syscall !== undefined) error.syscall = err.syscall;
      outcome = { error };
    }
    return { ...outcome, logs, secure: snapshot(paths.secureConfigFile), fallback: snapshot(fallbackFile) };
  } finally {
    (crypto as { randomBytes: unknown }).randomBytes = realRandom;
    console.error = realError;
    rmSync(root, { recursive: true, force: true });
  }
}

/** `maskApiKey(key)`. */
export function maskApiKey(key: string): string {
  return mask(key);
}
