import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureDataDir, type DataPaths } from '../src/data-dir';
import {
  assertNoLinkEntries,
  createBackup,
  readDatabaseMetadata,
  restoreFromBackupDir,
  verifyBackupDatabaseAgainstManifest,
} from '../src/storage';

function sqliteBytes(label: string): Buffer {
  const head = Buffer.from('SQLite format 3\0', 'utf8');
  const body = Buffer.alloc(200, label.charCodeAt(0) % 256);
  Buffer.from(label, 'utf8').copy(body, 0);
  return Buffer.concat([head, body]);
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function makeLivePaths(): DataPaths {
  return ensureDataDir(mkdtempSync(path.join(tmpdir(), 'myday-storage-live-')), '0.1.0-test');
}

interface BackupOpts {
  manifest?: 'matching' | 'hash-mismatch' | 'size-mismatch' | 'none';
  schemaVersion?: string;
  withMetadata?: boolean;
  junctionInAttachments?: boolean;
}

function makeBackupDir(opts: BackupOpts = {}): { dir: string; db: Buffer } {
  const dir = mkdtempSync(path.join(tmpdir(), 'myday-storage-backup-'));
  const db = sqliteBytes('backupdb');
  mkdirSync(path.join(dir, 'database'), { recursive: true });
  mkdirSync(path.join(dir, 'attachments'), { recursive: true });
  writeFileSync(path.join(dir, 'database', 'myday.db'), db);
  writeFileSync(path.join(dir, 'attachments', 'note.txt'), 'from-backup');

  const mode = opts.manifest ?? 'matching';
  if (mode !== 'none') {
    const manifest: Record<string, unknown> = {
      format: 'myday-backup',
      formatVersion: 1,
      kind: 'manual',
      reason: 'test',
      createdAt: new Date().toISOString(),
      appVersion: '0.1.0-test',
      schemaVersion: opts.schemaVersion ?? '20261213000000_init',
      databaseSha256: mode === 'hash-mismatch' ? sha256Hex(sqliteBytes('tampered')) : sha256Hex(db),
      databaseSizeBytes: mode === 'size-mismatch' ? db.length + 1 : db.length,
      contents: ['database/myday.db'],
    };
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest), 'utf8');
  }

  if (opts.withMetadata !== false) {
    writeFileSync(
      path.join(dir, 'database', 'database-metadata.json'),
      JSON.stringify({
        appVersion: '0.1.0-test',
        schemaVersion: opts.schemaVersion ?? '20261213000000_init',
        lastBackupAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );
  }

  if (opts.junctionInAttachments) {
    const outside = mkdtempSync(path.join(tmpdir(), 'myday-storage-outside-'));
    writeFileSync(path.join(outside, 'secret.txt'), 'outside-the-backup');
    symlinkSync(outside, path.join(dir, 'attachments', 'linked-dir'), 'junction');
  }
  return { dir, db };
}

function writeLiveDb(paths: DataPaths, label: string): Buffer {
  const buf = sqliteBytes(label);
  writeFileSync(paths.databaseFile, buf);
  writeFileSync(path.join(paths.attachmentsDir, 'keep.txt'), 'live-keep');
  return buf;
}

describe('restoreFromBackupDir manifest verification (F-B2)', () => {
  it('restores when the manifest hash and size match', () => {
    const paths = makeLivePaths();
    writeLiveDb(paths, 'livedbxx');
    const { dir, db } = makeBackupDir();
    restoreFromBackupDir(paths, dir);
    expect(readFileSync(paths.databaseFile)).toEqual(db);
    expect(readFileSync(path.join(paths.attachmentsDir, 'note.txt'), 'utf8')).toBe('from-backup');
  });

  it('rejects a tampered database whose hash differs from the manifest, live data untouched', () => {
    const paths = makeLivePaths();
    const live = writeLiveDb(paths, 'livedbxx');
    const { dir } = makeBackupDir({ manifest: 'hash-mismatch' });
    expect(() => restoreFromBackupDir(paths, dir)).toThrow(/hash does not match/i);
    expect(readFileSync(paths.databaseFile)).toEqual(live);
    expect(readFileSync(path.join(paths.attachmentsDir, 'keep.txt'), 'utf8')).toBe('live-keep');
  });

  it('rejects a database whose size differs from the manifest', () => {
    const paths = makeLivePaths();
    writeLiveDb(paths, 'livedbxx');
    const { dir } = makeBackupDir({ manifest: 'size-mismatch' });
    expect(() => restoreFromBackupDir(paths, dir)).toThrow(/size does not match/i);
  });

  it('verifyBackupDatabaseAgainstManifest throws on mismatch and passes on match', () => {
    const good = makeBackupDir();
    const dbFile = path.join(good.dir, 'database', 'myday.db');
    expect(() => verifyBackupDatabaseAgainstManifest(good.dir, dbFile)).not.toThrow();
    const bad = makeBackupDir({ manifest: 'hash-mismatch' });
    expect(() => verifyBackupDatabaseAgainstManifest(bad.dir, path.join(bad.dir, 'database', 'myday.db'))).toThrow();
  });
});

describe('restoreFromBackupDir link screening (F-B3)', () => {
  it('rejects an attachments tree containing a junction, live data untouched', () => {
    const paths = makeLivePaths();
    const live = writeLiveDb(paths, 'livedbxx');
    const { dir } = makeBackupDir({ junctionInAttachments: true });
    expect(() => restoreFromBackupDir(paths, dir)).toThrow(/symbolic link|junction/i);
    expect(readFileSync(paths.databaseFile)).toEqual(live);
    expect(readFileSync(path.join(paths.attachmentsDir, 'keep.txt'), 'utf8')).toBe('live-keep');
  });

  it('assertNoLinkEntries flags a junction but allows a plain tree', () => {
    const { dir } = makeBackupDir({ junctionInAttachments: true });
    expect(() => assertNoLinkEntries(path.join(dir, 'attachments'))).toThrow(/symbolic link|junction/i);
    const clean = makeBackupDir();
    expect(() => assertNoLinkEntries(path.join(clean.dir, 'attachments'))).not.toThrow();
    expect(!existsSync(path.join(clean.dir, 'nope'))).toBe(true);
  });
});

describe('restoreFromBackupDir schemaVersion trust (F-B4)', () => {
  it('strips a spoofed schemaVersion from restored metadata', () => {
    const paths = makeLivePaths();
    writeLiveDb(paths, 'livedbxx');
    const { dir } = makeBackupDir({ schemaVersion: '20990101000000_spoofed' });
    restoreFromBackupDir(paths, dir);
    const meta = readDatabaseMetadata(paths);
    expect(meta.schemaVersion).toBeUndefined();
    // Other fields survive; only the untrusted claim is dropped. With
    // schemaVersion unknown, needsPreMigrationBackup() forces a snapshot.
    expect(meta.lastBackupAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('strips a pre-existing live schemaVersion when the backup has no metadata', () => {
    const paths = makeLivePaths();
    writeLiveDb(paths, 'livedbxx');
    writeFileSync(
      paths.databaseMetadataFile,
      JSON.stringify({ appVersion: '0.1.0-test', schemaVersion: '20990101000000_spoofed' }),
      'utf8',
    );
    const { dir } = makeBackupDir({ withMetadata: false });
    restoreFromBackupDir(paths, dir);
    expect(readDatabaseMetadata(paths).schemaVersion).toBeUndefined();
  });
});

describe('createBackup → restoreFromBackupDir round-trip', () => {
  // The F-B2 tests hand-build backup folders. This proves the app's OWN
  // createBackup output (manifest hash/size included) restores cleanly into a
  // different data dir — i.e. the two halves agree end to end.
  it('a backup made by createBackup restores its database, attachments and ai-config into a fresh data dir', () => {
    const src = makeLivePaths();
    const db = writeLiveDb(src, 'roundtrp');
    writeFileSync(path.join(src.attachmentsDir, 'marker.txt'), 'from-src');
    writeFileSync(src.aiConfigFile, JSON.stringify({ provider: 'openai', model: 'gpt' }), 'utf8');

    const { backupDir, manifest } = createBackup(src, {
      kind: 'manual',
      reason: 'roundtrip',
      appVersion: '0.1.0-test',
      hasApiKey: true,
    });
    // The manifest records the real database hash, so a later restore verifies.
    expect(manifest.databaseSha256).toBe(sha256Hex(db));
    expect(manifest.hasApiKey).toBe(true);

    const dest = makeLivePaths();
    writeLiveDb(dest, 'otherdbx');
    writeFileSync(path.join(dest.attachmentsDir, 'stale.txt'), 'should-be-gone');

    restoreFromBackupDir(dest, backupDir);

    expect(readFileSync(dest.databaseFile)).toEqual(db);
    expect(readFileSync(path.join(dest.attachmentsDir, 'marker.txt'), 'utf8')).toBe('from-src');
    // Attachments are fully replaced, not merged: the destination-only file is gone.
    expect(existsSync(path.join(dest.attachmentsDir, 'stale.txt'))).toBe(false);
    expect(JSON.parse(readFileSync(dest.aiConfigFile, 'utf8')).provider).toBe('openai');
  });
});
