import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  aiEnv as originalAiEnv,
  DEFAULT_AI_CONFIG,
  isAllowedAiBaseUrl as originalIsAllowedAiBaseUrl,
  loadAiConfig,
  OPENAI_BASE_URL,
  saveAiConfig,
  sanitizeAiBaseUrl as originalSanitizeAiBaseUrl,
  testAiProvider,
  type AiConfig,
} from './ai-config';
import type { DataPaths } from './data-dir';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `apps/desktop/src/ai-config.ts`, like
 * `workers/reminders/src/index.bridge.ts`). `loadAiConfig` / `saveAiConfig` use the file system and
 * `testAiProvider` uses `fetch`: none crosses napi. The `*Once` exports run the REAL functions on
 * one JSON scenario and return what they did. Not imported by the app; delete it with the bridge
 * at cut-over.
 *
 * - Files are real: each call gets a fresh temp folder with `settings/ai-config.json` in the state
 *   the scenario asks for. The file's absolute path in an error message is replaced by
 *   `<aiConfigFile>` (it is random).
 * - `fetch` is a fake that first builds the real `new Request(url, init)` (undici's URL and header
 *   checks, e.g. credentials in the URL or a key that is not a ByteString, throw there as they do
 *   in real `fetch`), then logs the request and answers the scenario's next response.
 *   `AbortSignal.timeout(ms)` is replaced for the call so the log shows each timeout.
 *
 * Numbers that JSON cannot hold are written as the strings `"NaN"`, `"Infinity"`, `"-Infinity"`
 * and `"-0"`. Anything else that does not fit the scenario shape throws `TypeError: invalid
 * scenario`.
 */

const INVALID = 'invalid scenario';
const FILE_TOKEN = '<aiConfigFile>';

type Obj = Record<string, unknown>;

function fail(): never {
  throw new TypeError(INVALID);
}

function parse(input: string): unknown {
  try {
    return JSON.parse(input);
  } catch {
    return fail();
  }
}

function obj(value: unknown, required: string[], optional: string[]): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail();
  const record = value as Obj;
  for (const key of Object.keys(record)) if (!required.includes(key) && !optional.includes(key)) fail();
  for (const key of required) if (!(key in record)) fail();
  return record;
}

function str(value: unknown): string {
  if (typeof value !== 'string') fail();
  return value;
}

function num(value: unknown): number {
  if (typeof value === 'number') return value;
  switch (value) {
    case 'NaN':
      return Number.NaN;
    case 'Infinity':
      return Number.POSITIVE_INFINITY;
    case '-Infinity':
      return Number.NEGATIVE_INFINITY;
    case '-0':
      return -0;
    default:
      return fail();
  }
}

function configOf(value: unknown): AiConfig {
  const c = obj(value, ['provider', 'model', 'baseUrl', 'temperature', 'maxTokens'], []);
  return {
    provider: str(c.provider) as AiConfig['provider'],
    model: str(c.model),
    baseUrl: str(c.baseUrl),
    temperature: num(c.temperature),
    maxTokens: num(c.maxTokens),
  };
}

/** The file's state before the call: absent, a folder, text (written as UTF-8) or raw bytes. */
type FileState = { kind: 'none' } | { kind: 'directory' } | { kind: 'bytes'; bytes: Buffer };

function fileOf(value: unknown): FileState {
  if (value === undefined) return { kind: 'none' };
  const f = obj(value, [], ['text', 'base64', 'directory']);
  const keys = Object.keys(f);
  if (keys.length !== 1) fail();
  if (keys[0] === 'directory') {
    if (f.directory !== true) fail();
    return { kind: 'directory' };
  }
  if (keys[0] === 'text') return { kind: 'bytes', bytes: Buffer.from(str(f.text), 'utf8') };
  const b64 = str(f.base64);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) fail();
  return { kind: 'bytes', bytes: Buffer.from(b64, 'base64') };
}

function errorOf(err: unknown, file: string): Obj {
  const e = err as { name?: unknown; message?: unknown; code?: unknown; syscall?: unknown };
  return {
    name: String(e.name),
    message: String(e.message).split(file).join(FILE_TOKEN),
    code: e.code === undefined ? null : String(e.code),
    syscall: e.syscall === undefined ? null : String(e.syscall),
  };
}

/** Runs `fn` with a fresh `settings/ai-config.json` in the given state; always cleans up. */
function withFile<T>(
  state: FileState,
  parent: 'present' | 'missing',
  readonly: boolean,
  fn: (paths: DataPaths, file: string) => T,
): T {
  const root = mkdtempSync(path.join(tmpdir(), 'myday-ai-bridge-'));
  const settingsDir = path.join(root, 'settings');
  const file = path.join(settingsDir, 'ai-config.json');
  try {
    if (parent === 'present') mkdirSync(settingsDir);
    if (state.kind === 'directory') mkdirSync(file);
    if (state.kind === 'bytes') writeFileSync(file, state.bytes);
    if (readonly) chmodSync(file, 0o444);
    return fn({ aiConfigFile: file } as DataPaths, file);
  } finally {
    try {
      if (readonly) chmodSync(file, 0o666);
    } catch {
      // already gone
    }
    rmSync(root, { recursive: true, force: true });
  }
}

function fileAfter(file: string): Obj {
  try {
    if (statSync(file).isDirectory()) return { directory: true };
  } catch {
    return { none: true };
  }
  return { base64: readFileSync(file).toString('base64') };
}

// ---------- pure exports ----------

export function isAllowedAiBaseUrl(value: string): boolean {
  return originalIsAllowedAiBaseUrl(value);
}

export function sanitizeAiBaseUrl(value: unknown): string {
  return originalSanitizeAiBaseUrl(value);
}

export function aiEnv(config: AiConfig, apiKey: string): Record<string, string> {
  return originalAiEnv(config, apiKey);
}

/** `DEFAULT_AI_CONFIG`, copied (the constant itself is mutable shared state). */
export function defaultAiConfig(): AiConfig {
  return { ...DEFAULT_AI_CONFIG };
}

export function openAiBaseUrl(): string {
  return OPENAI_BASE_URL;
}

/** `aiEnv` for configs whose numbers JSON cannot hold. Scenario: `{ config, apiKey }`. */
export function aiEnvOnce(input: string): Record<string, string> {
  const s = obj(parse(input), ['config', 'apiKey'], []);
  return originalAiEnv(configOf(s.config), str(s.apiKey));
}

// ---------- file system ----------

/**
 * One `loadAiConfig(paths)` call. Scenario: `{ file?: { text } | { base64 } | { directory: true } }`
 * (no `file`: the file does not exist).
 */
export function loadAiConfigOnce(input: string): Record<string, unknown> {
  const s = obj(parse(input), [], ['file']);
  const state = fileOf(s.file);
  return withFile(state, 'present', false, (paths) => ({ result: loadAiConfig(paths) }));
}

/**
 * One `saveAiConfig(paths, config)` call. Scenario: `{ config, file?: <as loadAiConfigOnce>,
 * parent?: 'present' | 'missing', readonly?: boolean }` (`readonly` needs an existing file).
 * Output: `{ result }` or `{ error: { name, message, code, syscall } }`, and the file afterwards
 * (`{ base64 }`, `{ directory: true }` or `{ none: true }`).
 */
export function saveAiConfigOnce(input: string): Record<string, unknown> {
  const s = obj(parse(input), ['config'], ['file', 'parent', 'readonly']);
  const config = configOf(s.config);
  const state = fileOf(s.file);
  const parent = s.parent === undefined ? 'present' : str(s.parent);
  if (parent !== 'present' && parent !== 'missing') fail();
  if (parent === 'missing' && state.kind !== 'none') fail();
  const readonly = s.readonly === undefined ? false : s.readonly;
  if (typeof readonly !== 'boolean') fail();
  if (readonly && state.kind !== 'bytes') fail();
  return withFile(state, parent, readonly, (paths, file) => {
    let outcome: Obj;
    try {
      outcome = { result: saveAiConfig(paths, config) };
    } catch (err) {
      outcome = { error: errorOf(err, file) };
    }
    return { ...outcome, file: fileAfter(file) };
  });
}

// ---------- network ----------

type Reply = { status: number } | { reject: true };

function repliesOf(value: unknown): Reply[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail();
  return value.map((v): Reply => {
    const r = obj(v, [], ['status', 'reject']);
    if (Object.keys(r).length !== 1) fail();
    if ('reject' in r) {
      if (r.reject !== true) fail();
      return { reject: true };
    }
    const status = r.status;
    if (typeof status !== 'number' || !Number.isInteger(status) || status < 200 || status > 599) fail();
    return { status };
  });
}

/**
 * One `testAiProvider(config, apiKey)` call. Scenario: `{ config, apiKey, replies?: [{ status } |
 * { reject: true }] }`: the fake `fetch` answers its n-th valid request with the n-th reply (a
 * response with that status, or a rejected promise as for a network error or a timeout); with no
 * reply left it rejects. Output: `{ result, requests: [{ url, method, headers, body, timeoutMs }] }`.
 */
export async function testAiProviderOnce(input: string): Promise<Record<string, unknown>> {
  const s = obj(parse(input), ['config', 'apiKey'], ['replies']);
  const config = configOf(s.config);
  const apiKey = str(s.apiKey);
  const replies = repliesOf(s.replies);

  const requests: Obj[] = [];
  const timeouts = new WeakMap<AbortSignal, number>();
  const realFetch = globalThis.fetch;
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const signal = new AbortController().signal;
    timeouts.set(signal, ms);
    return signal;
  };
  globalThis.fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    new Request(url, init);
    requests.push({
      url: String(url),
      method: init?.method ?? 'GET',
      headers: init?.headers ?? null,
      body: init?.body ?? null,
      timeoutMs: init?.signal ? (timeouts.get(init.signal) ?? null) : null,
    });
    const reply = replies.shift();
    if (!reply || 'reject' in reply) throw new TypeError('fetch failed');
    return { ok: reply.status >= 200 && reply.status <= 299, status: reply.status } as Response;
  };
  try {
    const result = await testAiProvider(config, apiKey);
    return { result, requests };
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
  }
}
