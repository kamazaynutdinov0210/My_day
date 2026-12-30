import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dataPaths } from './data-dir';
import type * as Storage from './storage';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `storage.ts`). Not imported by the app; delete it
 * with the bridge at cut-over.
 *
 * Each call builds a data folder in a new temporary directory, runs one `storage.ts` function on
 * it and returns what it gave (or threw) and the folder's files afterwards. The clock, the random
 * bytes and the disk numbers are fixed by the scenario: `new Date()` is `now`, `randomBytes(n)` gives
 * `n` bytes of 1 on its first call, 2 on the second, and so on, and `statfsSync` gives `disk` (or
 * throws when there is none).
 *
 * Scenario (JSON): `{ now, disk?, tree, call }`.
 * - `now`: integer milliseconds since 1970 (`Date` range).
 * - `disk`: `{ bavail, bsize, blocks }`, non-negative safe integers.
 * - `tree`: entries `{ path, text }`, `{ path, base64 }`, `{ path, dir: true, mtime? }` or
 *   `{ path, link }`. Paths are relative to the data folder, `/`-separated, at most 100 characters
 *   and 6 names of 1 to 48 ASCII letters, digits, `_`, `-` and `.` (not first or last), no Windows device name, and no
 *   two paths differ only in letter case (paths stay under Windows' 260 characters). Parents are
 *   made as folders. Every folder gets `mtime` (ms, below 2^32 s, default 1700000000000) once the
 *   tree is built. A `link` is a junction to another path that is a folder or missing; links stand
 *   only in a backup folder (`backups/<kind>/<name>`, or inside one but not in its `database/` or
 *   `settings/`), where restore and listing meet them.
 * - `call`: `{ fn, ...arguments }`, one per export; path arguments are relative like `tree`'s.
 *
 * Result: `{ result } | { error: { name, message, code?, syscall? } }` and `tree`, the folder's
 * entries afterwards (`{ path, base64 }`, `{ path, dir: true }` or `{ path, link }`), sorted. The
 * result is what `JSON.stringify` keeps of it. The temporary folder is shown as `<root>`.
 */

type Entry =
  | { path: string; text: string }
  | { path: string; base64: string }
  | { path: string; dir: true; mtime?: number }
  | { path: string; link: string };

interface Disk {
  bavail: number;
  bsize: number;
  blocks: number;
}

type Call =
  | { fn: 'readDatabaseMetadata' }
  | { fn: 'updateDatabaseMetadata'; patch: Record<string, unknown>; appVersion: string }
  | { fn: 'dirSize'; dir: string }
  | { fn: 'verifySqliteFile'; file: string }
  | { fn: 'getStorageInfo'; appVersion: string }
  | { fn: 'createBackup'; kind: 'manual' | 'automatic'; reason: string; appVersion: string; hasApiKey?: unknown }
  | { fn: 'resolveBackupPath'; id: string }
  | { fn: 'listBackups' }
  | { fn: 'readBackupManifest'; dir: string }
  | { fn: 'verifyBackupDatabaseAgainstManifest'; dir: string; db: string }
  | { fn: 'assertNoLinkEntries'; dir: string }
  | { fn: 'restoreFromBackupDir'; dir: string }
  | { fn: 'pruneAutomaticBackups'; retentionCount: number };

interface Scenario {
  now: number;
  disk?: Disk;
  tree: Entry[];
  call: Call;
}

const req = createRequire(__filename);
const fs = req('node:fs') as typeof import('node:fs');
const crypto = req('node:crypto') as typeof import('node:crypto');
const storage = req('./storage') as typeof Storage;

const DEFAULT_MTIME = 1_700_000_000_000;
const MAX_TIME = 8.64e15;
const MAX_MTIME = 4_294_967_295_999; // 2106-02-07T06:28:15.999Z: utimesSync wraps at 2^32 s
const DEVICE = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;
const NAME = /^[A-Za-z0-9_-]([A-Za-z0-9._-]{0,46}[A-Za-z0-9_-])?$/;

function fail(): never {
  throw new TypeError('invalid scenario');
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
const isInt = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** A relative path of the scenario; `''` (the data folder) only where `root` allows it. */
function checkPath(p: unknown, root = false): string {
  if (typeof p !== 'string') fail();
  if (p === '') return root ? p : fail();
  if (p.length > 100) fail();
  const names = p.split('/');
  if (names.length > 6) fail();
  for (const name of names) {
    if (!NAME.test(name) || DEVICE.test(name.split('.')[0])) fail();
  }
  return p;
}

const under = (p: string, parent: string) => p.toLowerCase() === parent.toLowerCase() || p.toLowerCase().startsWith(`${parent.toLowerCase()}/`);

function checkTree(tree: unknown): Entry[] {
  if (!Array.isArray(tree) || tree.length > 200) fail();
  const seen = new Set<string>();
  const files: string[] = [];
  const links: string[] = [];
  for (const e of tree as unknown[]) {
    if (!isObject(e)) fail();
    const p = checkPath(e.path);
    if (seen.has(p.toLowerCase())) fail();
    seen.add(p.toLowerCase());
    if (typeof e.text === 'string' && hasOnly(e, ['path', 'text'])) files.push(p);
    else if (typeof e.base64 === 'string' && hasOnly(e, ['path', 'base64'])) files.push(p);
    else if (e.dir === true && hasOnly(e, ['path', 'dir', 'mtime'])) {
      if (e.mtime !== undefined && !isInt(e.mtime, 0, MAX_MTIME)) fail();
    } else if (typeof e.link === 'string' && hasOnly(e, ['path', 'link'])) {
      checkPath(e.link);
      if (!/^backups\/(manual|automatic)\/[^/]+(\/.+)?$/i.test(p) || /^([^/]+\/){3}(database|settings)(\/|$)/i.test(p)) fail();
      links.push(p);
    } else fail();
  }
  const leaves = [...files, ...links];
  for (const e of tree as Entry[]) {
    // Nothing inside a file or a link.
    if (leaves.some((leaf) => leaf !== e.path && under(e.path, leaf))) fail();
    if ('link' in e) {
      // A link points at a folder or a missing path, never at or into a file or a link.
      if (leaves.some((leaf) => under(e.link, leaf)) || under(e.link, e.path)) fail();
    }
  }
  return tree as Entry[];
}

function checkCall(call: unknown): Call {
  if (!isObject(call) || typeof call.fn !== 'string') fail();
  const c = call;
  const only = (...keys: string[]) => {
    if (!hasOnly(c, ['fn', ...keys]) || !keys.every((k) => k in c)) fail();
  };
  switch (c.fn) {
    case 'readDatabaseMetadata':
    case 'listBackups':
      only();
      break;
    case 'updateDatabaseMetadata':
      only('patch', 'appVersion');
      if (!isObject(c.patch) || typeof c.appVersion !== 'string') fail();
      break;
    case 'dirSize':
      only('dir');
      checkPath(c.dir, true);
      break;
    case 'verifySqliteFile':
      only('file');
      checkPath(c.file, true);
      break;
    case 'getStorageInfo':
      only('appVersion');
      if (typeof c.appVersion !== 'string') fail();
      break;
    case 'createBackup':
      if (!hasOnly(c, ['fn', 'kind', 'reason', 'appVersion', 'hasApiKey'])) fail();
      if ((c.kind !== 'manual' && c.kind !== 'automatic') || typeof c.reason !== 'string' || typeof c.appVersion !== 'string') fail();
      break;
    case 'resolveBackupPath':
      only('id');
      if (typeof c.id !== 'string') fail();
      break;
    case 'readBackupManifest':
    case 'assertNoLinkEntries':
    case 'restoreFromBackupDir':
      only('dir');
      checkPath(c.dir, true);
      break;
    case 'verifyBackupDatabaseAgainstManifest':
      only('dir', 'db');
      checkPath(c.dir, true);
      checkPath(c.db, true);
      break;
    case 'pruneAutomaticBackups':
      only('retentionCount');
      if (typeof c.retentionCount !== 'number') fail();
      break;
    default:
      fail();
  }
  return c as unknown as Call;
}

function parse(input: string): Scenario {
  let s: unknown;
  try {
    s = JSON.parse(input);
  } catch {
    return fail();
  }
  if (!isObject(s) || !hasOnly(s, ['now', 'disk', 'tree', 'call'])) fail();
  if (!isInt(s.now, -MAX_TIME, MAX_TIME)) fail();
  if (s.disk !== undefined) {
    const d = s.disk;
    if (!isObject(d) || !hasOnly(d, ['bavail', 'bsize', 'blocks'])) fail();
    for (const k of ['bavail', 'bsize', 'blocks']) {
      if (!isInt(d[k], 0, Number.MAX_SAFE_INTEGER)) fail();
    }
  }
  return { now: s.now as number, disk: s.disk as Disk | undefined, tree: checkTree(s.tree), call: checkCall(s.call) };
}

const at = (root: string, rel: string) => (rel === '' ? root : path.join(root, ...rel.split('/')));

function build(root: string, tree: Entry[]): void {
  const dirs = new Map<string, number>();
  const dirOf = (rel: string) => {
    const names = rel.split('/');
    for (let i = 1; i < names.length; i++) {
      const parent = names.slice(0, i).join('/');
      if (!dirs.has(parent)) dirs.set(parent, DEFAULT_MTIME);
    }
    mkdirSync(path.dirname(at(root, rel)), { recursive: true });
  };
  for (const e of tree) {
    dirOf(e.path);
    if ('text' in e) writeFileSync(at(root, e.path), e.text, 'utf8');
    else if ('base64' in e) writeFileSync(at(root, e.path), Buffer.from(e.base64, 'base64'));
    else if ('dir' in e) {
      mkdirSync(at(root, e.path), { recursive: true });
      dirs.set(e.path, e.mtime ?? DEFAULT_MTIME);
    }
  }
  for (const e of tree) {
    if ('link' in e) symlinkSync(at(root, e.link), at(root, e.path), 'junction');
  }
  // Deepest first, so setting a folder's time does not change its parent's.
  for (const [rel, mtime] of [...dirs].sort((a, b) => b[0].split('/').length - a[0].split('/').length)) {
    utimesSync(at(root, rel), mtime / 1000, mtime / 1000);
  }
}

function snapshot(root: string, hide: (s: string) => string): unknown[] {
  const out: { path: string; [k: string]: unknown }[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) out.push({ path: r, link: hide(readlinkSync(full)) });
      else if (e.isDirectory()) {
        out.push({ path: r, dir: true });
        walk(full, r);
      } else out.push({ path: r, base64: readFileSync(full).toString('base64') });
    }
  };
  walk(root, '');
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function hideDeep(value: unknown, hide: (s: string) => string): unknown {
  if (typeof value === 'string') return hide(value);
  if (Array.isArray(value)) return value.map((v) => hideDeep(v, hide));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideDeep(v, hide)]));
  return value;
}

function run(paths: ReturnType<typeof dataPaths>, root: string, c: Call): unknown {
  switch (c.fn) {
    case 'readDatabaseMetadata':
      return storage.readDatabaseMetadata(paths);
    case 'updateDatabaseMetadata':
      return storage.updateDatabaseMetadata(paths, c.patch, c.appVersion);
    case 'dirSize':
      return storage.dirSize(at(root, c.dir));
    case 'verifySqliteFile':
      return storage.verifySqliteFile(at(root, c.file));
    case 'getStorageInfo':
      return storage.getStorageInfo(paths, c.appVersion);
    case 'createBackup': {
      const opts: Parameters<typeof storage.createBackup>[1] = { kind: c.kind, reason: c.reason, appVersion: c.appVersion };
      if ('hasApiKey' in c) opts.hasApiKey = c.hasApiKey as boolean;
      return storage.createBackup(paths, opts);
    }
    case 'resolveBackupPath':
      return storage.resolveBackupPath(paths, c.id);
    case 'listBackups':
      return storage.listBackups(paths);
    case 'readBackupManifest':
      return storage.readBackupManifest(at(root, c.dir));
    case 'verifyBackupDatabaseAgainstManifest':
      return storage.verifyBackupDatabaseAgainstManifest(at(root, c.dir), at(root, c.db));
    case 'assertNoLinkEntries':
      return storage.assertNoLinkEntries(at(root, c.dir));
    case 'restoreFromBackupDir':
      return storage.restoreFromBackupDir(paths, at(root, c.dir));
    case 'pruneAutomaticBackups':
      return storage.pruneAutomaticBackups(paths, c.retentionCount);
  }
}

/** One `storage.ts` call on a scenario. */
export function storageOnce(input: string): unknown {
  const s = parse(input);
  const base = mkdtempSync(path.join(tmpdir(), 'myday-storage-bridge-'));
  const root = path.join(base, 'data');
  const hide = (text: string) => text.split(root).join('<root>');
  const paths = dataPaths(root);
  const RealDate = Date;
  const realRandom = crypto.randomBytes;
  const realStatfs = fs.statfsSync;
  let randomCalls = 0;
  try {
    mkdirSync(root);
    build(root, s.tree);
    class FixedDate extends RealDate {
      constructor(...args: ConstructorParameters<typeof Date> | []) {
        if (args.length === 0) super(s.now);
        else super(...(args as ConstructorParameters<typeof Date>));
      }
      static now(): number {
        return s.now;
      }
    }
    globalThis.Date = FixedDate as DateConstructor;
    (crypto as { randomBytes: unknown }).randomBytes = (n: number) => Buffer.alloc(n, ++randomCalls);
    (fs as { statfsSync: unknown }).statfsSync = () => {
      if (!s.disk) throw new Error('statfs unavailable');
      return { type: 0, bsize: s.disk.bsize, frsize: s.disk.bsize, blocks: s.disk.blocks, bfree: s.disk.bavail, bavail: s.disk.bavail, files: 0, ffree: 0 };
    };
    let outcome: Record<string, unknown>;
    try {
      const result = run(paths, root, s.call);
      outcome = { result: hideDeep(JSON.parse(JSON.stringify(result === undefined ? null : result)), hide) };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      const error: Record<string, unknown> = { name: err.name, message: hide(String(err.message)) };
      if (err.code !== undefined) error.code = err.code;
      if (err.syscall !== undefined) error.syscall = err.syscall;
      outcome = { error };
    }
    return { ...outcome, tree: snapshot(root, hide) };
  } finally {
    globalThis.Date = RealDate;
    (crypto as { randomBytes: unknown }).randomBytes = realRandom;
    (fs as { statfsSync: unknown }).statfsSync = realStatfs;
    rmSync(base, { recursive: true, force: true });
  }
}
