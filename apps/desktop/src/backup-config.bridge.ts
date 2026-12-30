import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DEFAULT_BACKUP_CONFIG, loadBackupConfig, saveBackupConfig, type BackupConfig } from './backup-config';
import type { DataPaths } from './data-dir';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `apps/desktop/src/backup-config.ts`, like
 * `ai-config.bridge.ts`). `loadBackupConfig` / `saveBackupConfig` use the file system, which does
 * not cross napi. The `*Once` exports run the REAL functions on one JSON scenario and return what
 * they did. Not imported by the app; delete it with the bridge at cut-over.
 *
 * Files are real: each call gets a fresh temp folder with `settings/backup-config.json` in the
 * state the scenario asks for. The file's absolute path in an error message is replaced by
 * `<backupConfigFile>` (it is random).
 *
 * The config passed to `saveBackupConfig` has the shape `validateBackupConfig` in `main.ts` gives
 * it: a boolean, `'daily'` or `'weekly'`, and any number (IPC keeps NaN and the infinities), written
 * as the strings `"NaN"`, `"Infinity"`, `"-Infinity"` and `"-0"` where JSON cannot hold it.
 * Anything else that does not fit the scenario shape throws `TypeError: invalid scenario`.
 */

const INVALID = 'invalid scenario';
const FILE_TOKEN = '<backupConfigFile>';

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

function configOf(value: unknown): BackupConfig {
  const c = obj(value, ['automaticEnabled', 'interval', 'retentionCount'], []);
  if (typeof c.automaticEnabled !== 'boolean') fail();
  if (c.interval !== 'daily' && c.interval !== 'weekly') fail();
  return { automaticEnabled: c.automaticEnabled, interval: c.interval, retentionCount: num(c.retentionCount) };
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
  if (keys[0] === 'text') {
    if (typeof f.text !== 'string') fail();
    return { kind: 'bytes', bytes: Buffer.from(f.text, 'utf8') };
  }
  const b64 = f.base64;
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) fail();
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

/** Runs `fn` with a fresh `settings/backup-config.json` in the given state; always cleans up. */
function withFile<T>(
  state: FileState,
  parent: 'present' | 'missing',
  readonly: boolean,
  fn: (paths: DataPaths, file: string) => T,
): T {
  const root = mkdtempSync(path.join(tmpdir(), 'myday-backup-bridge-'));
  const settingsDir = path.join(root, 'settings');
  const file = path.join(settingsDir, 'backup-config.json');
  try {
    if (parent === 'present') mkdirSync(settingsDir);
    if (state.kind === 'directory') mkdirSync(file);
    if (state.kind === 'bytes') writeFileSync(file, state.bytes);
    if (readonly) chmodSync(file, 0o444);
    return fn({ settingsDir } as DataPaths, file);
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

/** `DEFAULT_BACKUP_CONFIG`, copied (the constant itself is mutable shared state). */
export function defaultBackupConfig(): BackupConfig {
  return { ...DEFAULT_BACKUP_CONFIG };
}

/**
 * One `loadBackupConfig(paths)` call. Scenario: `{ file?: { text } | { base64 } | { directory: true } }`
 * (no `file`: the file does not exist).
 */
export function loadBackupConfigOnce(input: string): Record<string, unknown> {
  const s = obj(parse(input), [], ['file']);
  const state = fileOf(s.file);
  return withFile(state, 'present', false, (paths) => ({ result: loadBackupConfig(paths) }));
}

/**
 * One `saveBackupConfig(paths, config)` call. Scenario: `{ config, file?: <as loadBackupConfigOnce>,
 * parent?: 'present' | 'missing', readonly?: boolean }` (`readonly` needs an existing file).
 * Output: `{ result }` or `{ error: { name, message, code, syscall } }`, and the file afterwards
 * (`{ base64 }`, `{ directory: true }` or `{ none: true }`).
 */
export function saveBackupConfigOnce(input: string): Record<string, unknown> {
  const s = obj(parse(input), ['config'], ['file', 'parent', 'readonly']);
  const config = configOf(s.config);
  const state = fileOf(s.file);
  const parent = s.parent === undefined ? 'present' : s.parent;
  if (parent !== 'present' && parent !== 'missing') fail();
  if (parent === 'missing' && state.kind !== 'none') fail();
  const readonly = s.readonly === undefined ? false : s.readonly;
  if (typeof readonly !== 'boolean') fail();
  if (readonly && state.kind !== 'bytes') fail();
  return withFile(state, parent, readonly, (paths, file) => {
    let outcome: Obj;
    try {
      outcome = { result: saveBackupConfig(paths, config) };
    } catch (err) {
      outcome = { error: errorOf(err, file) };
    }
    return { ...outcome, file: fileAfter(file) };
  });
}
