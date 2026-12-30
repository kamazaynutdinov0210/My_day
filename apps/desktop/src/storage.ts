import { createHash, randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { DataPaths } from './data-dir';

export interface DatabaseMetadata {
  appVersion?: string;
  schemaVersion?: string;
  lastBackupAt?: string | null;
  lastIntegrityCheckAt?: string | null;
  [key: string]: unknown;
}

export interface BackupManifest {
  format: 'myday-backup';
  formatVersion: 1;
  kind: 'manual' | 'automatic';
  reason: string;
  createdAt: string;
  appVersion: string;
  schemaVersion: string;
  databaseSha256?: string;
  databaseSizeBytes?: number;
  hasApiKey?: boolean;
  contents: string[];
}

export interface BackupInfo {
  id: string;
  kind: 'manual' | 'automatic';
  createdAt: string;
  appVersion?: string;
  schemaVersion?: string;
  sizeBytes: number;
  hasDatabase: boolean;
  reason?: string;
}

export interface StorageInfo {
  dataDir: string;
  databaseSizeBytes: number;
  attachmentsSizeBytes: number;
  backupsSizeBytes: number;
  analyticsSizeBytes: number;
  exportsSizeBytes: number;
  cacheSizeBytes: number;
  totalSizeBytes: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  lastBackupAt: string | null;
  lastIntegrityCheckAt: string | null;
  appVersion: string;
  schemaVersion: string;
}

export function readDatabaseMetadata(paths: DataPaths): DatabaseMetadata {
  try {
    if (!existsSync(paths.databaseMetadataFile)) return {};
    return JSON.parse(readFileSync(paths.databaseMetadataFile, 'utf8')) as DatabaseMetadata;
  } catch {
    return {};
  }
}

export function updateDatabaseMetadata(paths: DataPaths, patch: DatabaseMetadata, appVersion: string): DatabaseMetadata {
  const current = readDatabaseMetadata(paths);
  const next: DatabaseMetadata = {
    appVersion,
    schemaVersion: '20261213000000_init',
    ...current,
    ...patch,
  };
  writeFileSync(paths.databaseMetadataFile, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop() as string;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else total += statSync(full).size;
    }
  }
  return total;
}

function fileSha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function verifySqliteFile(file: string): boolean {
  try {
    if (!existsSync(file)) return false;
    if (statSync(file).size < 100) return false;
    const header = readFileSync(file).subarray(0, 16).toString('utf8');
    return header.startsWith('SQLite format 3');
  } catch {
    return false;
  }
}

function stamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function getStorageInfo(paths: DataPaths, appVersion: string): StorageInfo {
  const metadata = readDatabaseMetadata(paths);
  let diskFreeBytes: number | null = null;
  let diskTotalBytes: number | null = null;
  try {
    const stats = statfsSync(paths.root);
    diskFreeBytes = stats.bavail * stats.bsize;
    diskTotalBytes = stats.blocks * stats.bsize;
  } catch {
    // statfs is unavailable on some filesystems; the UI shows "—".
  }
  const databaseSizeBytes = existsSync(paths.databaseFile) ? statSync(paths.databaseFile).size : 0;
  const attachmentsSizeBytes = dirSize(paths.attachmentsDir);
  const backupsSizeBytes = dirSize(paths.backupsDir);
  const analyticsSizeBytes = dirSize(path.join(paths.root, 'analytics'));
  const exportsSizeBytes = dirSize(path.join(paths.root, 'exports'));
  const cacheSizeBytes = dirSize(paths.cacheDir);
  return {
    dataDir: paths.root,
    databaseSizeBytes,
    attachmentsSizeBytes,
    backupsSizeBytes,
    analyticsSizeBytes,
    exportsSizeBytes,
    cacheSizeBytes,
    totalSizeBytes: databaseSizeBytes + attachmentsSizeBytes + backupsSizeBytes + analyticsSizeBytes + exportsSizeBytes + cacheSizeBytes,
    diskFreeBytes,
    diskTotalBytes,
    lastBackupAt: typeof metadata.lastBackupAt === 'string' ? metadata.lastBackupAt : null,
    lastIntegrityCheckAt: typeof metadata.lastIntegrityCheckAt === 'string' ? metadata.lastIntegrityCheckAt : null,
    appVersion,
    schemaVersion: typeof metadata.schemaVersion === 'string' ? metadata.schemaVersion : '20261213000000_init',
  };
}

/**
 * Create a backup folder. Callers must stop the API/worker first so the
 * SQLite file can be copied consistently. Secure secrets (CSRF/TOTP/AI key)
 * are deliberately excluded; the manifest only records whether an AI key
 * was configured on the source installation.
 */
export function createBackup(
  paths: DataPaths,
  opts: { kind: 'manual' | 'automatic'; reason: string; appVersion: string; hasApiKey?: boolean },
): { backupDir: string; manifest: BackupManifest } {
  if (!existsSync(paths.databaseFile)) {
    throw new Error('Database file not found; start the app once and try again.');
  }
  const parent = opts.kind === 'manual' ? paths.manualBackupsDir : paths.automaticBackupsDir;
  mkdirSync(parent, { recursive: true });
  let backupDir = path.join(parent, `myday-${opts.kind}-${stamp()}`);
  while (existsSync(backupDir)) {
    backupDir = path.join(parent, `myday-${opts.kind}-${stamp()}-${randomBytes(2).toString('hex')}`);
  }
  mkdirSync(path.join(backupDir, 'database'), { recursive: true });
  mkdirSync(path.join(backupDir, 'settings'), { recursive: true });

  cpSync(paths.databaseFile, path.join(backupDir, 'database', 'myday.db'));
  // Copy WAL sidecars when present so an uncheckpointed database stays whole.
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${paths.databaseFile}${suffix}`;
    if (existsSync(sidecar)) {
      cpSync(sidecar, path.join(backupDir, 'database', `myday.db${suffix}`));
    }
  }
  if (existsSync(paths.databaseMetadataFile)) {
    cpSync(paths.databaseMetadataFile, path.join(backupDir, 'database', 'database-metadata.json'));
  }
  if (existsSync(paths.aiConfigFile)) {
    cpSync(paths.aiConfigFile, path.join(backupDir, 'settings', 'ai-config.json'));
  }
  const attachmentsSrc = paths.attachmentsDir;
  if (existsSync(attachmentsSrc)) {
    cpSync(attachmentsSrc, path.join(backupDir, 'attachments'), { recursive: true });
  }
  const analyticsSrc = path.join(paths.root, 'analytics');
  if (existsSync(analyticsSrc)) {
    cpSync(analyticsSrc, path.join(backupDir, 'analytics'), { recursive: true });
  }

  const metadata = readDatabaseMetadata(paths);
  const manifest: BackupManifest = {
    format: 'myday-backup',
    formatVersion: 1,
    kind: opts.kind,
    reason: opts.reason,
    createdAt: new Date().toISOString(),
    appVersion: opts.appVersion,
    schemaVersion: typeof metadata.schemaVersion === 'string' ? metadata.schemaVersion : '20261213000000_init',
    databaseSha256: fileSha256(path.join(backupDir, 'database', 'myday.db')),
    databaseSizeBytes: statSync(path.join(backupDir, 'database', 'myday.db')).size,
    hasApiKey: Boolean(opts.hasApiKey),
    contents: ['database/myday.db', 'database/database-metadata.json', 'settings/ai-config.json', 'attachments/', 'analytics/'],
  };
  writeFileSync(path.join(backupDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  updateDatabaseMetadata(paths, { lastBackupAt: manifest.createdAt }, opts.appVersion);
  return { backupDir, manifest };
}

/** Resolve a renderer-supplied backup id (e.g. "manual/myday-manual-…") safely inside backups/. */
export function resolveBackupPath(paths: DataPaths, id: string): string {
  const resolved = path.resolve(paths.backupsDir, id);
  const backupsRoot = path.resolve(paths.backupsDir);
  if (resolved !== backupsRoot && !resolved.startsWith(`${backupsRoot}${path.sep}`)) {
    throw new Error('Invalid backup path');
  }
  return resolved;
}

export function listBackups(paths: DataPaths): BackupInfo[] {
  const out: BackupInfo[] = [];
  for (const kind of ['manual', 'automatic'] as const) {
    const parent = kind === 'manual' ? paths.manualBackupsDir : paths.automaticBackupsDir;
    if (!existsSync(parent)) continue;
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(parent, entry.name);
      const manifestFile = path.join(dir, 'manifest.json');
      let manifest: Partial<BackupManifest> = {};
      try {
        if (existsSync(manifestFile)) manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as BackupManifest;
      } catch {
        manifest = {};
      }
      out.push({
        id: `${kind}/${entry.name}`,
        kind,
        createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : statSync(dir).mtime.toISOString(),
        appVersion: manifest.appVersion,
        schemaVersion: manifest.schemaVersion,
        sizeBytes: dirSize(dir),
        hasDatabase: existsSync(path.join(dir, 'database', 'myday.db')),
        reason: manifest.reason,
      });
    }
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

/** Read manifest.json; null when absent (legacy/hand-made backups), throw when corrupt. */
export function readBackupManifest(backupDir: string): Partial<BackupManifest> | null {
  const manifestFile = path.join(backupDir, 'manifest.json');
  if (!existsSync(manifestFile)) return null;
  try {
    return JSON.parse(readFileSync(manifestFile, 'utf8')) as BackupManifest;
  } catch {
    throw new Error('Backup manifest is corrupt (manifest.json could not be parsed).');
  }
}

/**
 * F-B2: when the manifest records the database hash/size, the database being
 * restored must match them exactly. The SQLite header check alone would
 * silently accept a tampered/corrupted database with a valid header.
 */
export function verifyBackupDatabaseAgainstManifest(backupDir: string, dbSrc: string): void {
  const manifest = readBackupManifest(backupDir);
  if (!manifest) return;
  if (typeof manifest.databaseSizeBytes === 'number' && Number.isFinite(manifest.databaseSizeBytes)) {
    if (statSync(dbSrc).size !== manifest.databaseSizeBytes) {
      throw new Error('Backup database size does not match the manifest (backup is corrupted or tampered).');
    }
  }
  if (typeof manifest.databaseSha256 === 'string' && manifest.databaseSha256.trim()) {
    const expected = manifest.databaseSha256.trim().toLowerCase();
    if (fileSha256(dbSrc).toLowerCase() !== expected) {
      throw new Error('Backup database hash does not match the manifest (backup is corrupted or tampered).');
    }
  }
}

/**
 * F-B3: reject symlink/junction entries anywhere in a tree that is about to
 * be copied into the live data dir. lstat (not stat) so links are seen as
 * links instead of being silently followed out of the backup folder.
 */
export function assertNoLinkEntries(rootDir: string): void {
  if (!existsSync(rootDir)) return;
  const stack = [rootDir];
  while (stack.length) {
    const current = stack.pop() as string;
    const stats = lstatSync(current);
    if (stats.isSymbolicLink()) {
      throw new Error(`Backup contains a symbolic link or junction, which is not allowed: ${current}`);
    }
    if (stats.isDirectory()) {
      for (const entry of readdirSync(current)) {
        stack.push(path.join(current, entry));
      }
    }
  }
}

/** F-B4: a restored metadata file must never be able to claim a schemaVersion. */
function dropSchemaVersionFromMetadata(metadataFile: string): void {
  try {
    if (!existsSync(metadataFile)) return;
    const meta = JSON.parse(readFileSync(metadataFile, 'utf8')) as Record<string, unknown>;
    if (typeof meta === 'object' && meta !== null && !Array.isArray(meta)) {
      delete meta.schemaVersion;
      mkdirSync(path.dirname(metadataFile), { recursive: true });
      writeFileSync(metadataFile, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
      return;
    }
    rmSync(metadataFile, { force: true });
  } catch {
    rmSync(metadataFile, { force: true });
  }
}

/**
 * Replace the live database/attachments/settings with a backup's contents.
 * Callers must stop the API/worker first and create a pre-restore backup.
 */
export function restoreFromBackupDir(paths: DataPaths, backupDir: string): void {
  const dbSrc = path.join(backupDir, 'database', 'myday.db');
  if (!verifySqliteFile(dbSrc)) {
    throw new Error('Selected backup does not contain a valid database.');
  }
  // F-B2/F-B3 pre-flight checks run before anything live is touched: a
  // tampered database or a attachments tree hiding links aborts the restore
  // with the current data intact.
  verifyBackupDatabaseAgainstManifest(backupDir, dbSrc);
  const attachmentsSrc = path.join(backupDir, 'attachments');
  if (existsSync(attachmentsSrc)) assertNoLinkEntries(attachmentsSrc);
  const tmpFile = path.join(paths.databaseDir, `restore-${randomBytes(4).toString('hex')}.tmp`);
  cpSync(dbSrc, tmpFile);
  if (!verifySqliteFile(tmpFile)) {
    rmSync(tmpFile, { force: true });
    throw new Error('Backup database copy failed verification.');
  }
  // Remove stale WAL sidecars so they are never replayed onto the restored DB.
  for (const suffix of ['-wal', '-shm']) {
    rmSync(`${paths.databaseFile}${suffix}`, { force: true });
    const sidecarSrc = `${dbSrc}${suffix}`;
    if (existsSync(sidecarSrc)) {
      cpSync(sidecarSrc, `${tmpFile}${suffix}`);
    }
  }
  renameSync(tmpFile, paths.databaseFile);
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(`${tmpFile}${suffix}`)) {
      renameSync(`${tmpFile}${suffix}`, `${paths.databaseFile}${suffix}`);
    }
  }

  const metaSrc = path.join(backupDir, 'database', 'database-metadata.json');
  if (existsSync(metaSrc)) cpSync(metaSrc, paths.databaseMetadataFile);
  // F-B4: never trust a restored (or pre-existing) schemaVersion. With it
  // gone, needsPreMigrationBackup() reports "unknown" and forces a
  // pre-migration snapshot before the next `migrate deploy`, so a crafted
  // database-metadata.json can no longer skip that safety snapshot.
  dropSchemaVersionFromMetadata(paths.databaseMetadataFile);

  if (existsSync(attachmentsSrc)) {
    rmSync(paths.attachmentsDir, { recursive: true, force: true });
    // Links were already rejected above; dereference:false is belt-and-braces.
    cpSync(attachmentsSrc, paths.attachmentsDir, { recursive: true, dereference: false });
  }
  const aiSrc = path.join(backupDir, 'settings', 'ai-config.json');
  if (existsSync(aiSrc)) cpSync(aiSrc, paths.aiConfigFile);
}

export function pruneAutomaticBackups(paths: DataPaths, retentionCount: number): number {
  if (!Number.isFinite(retentionCount) || retentionCount < 1) return 0;
  const automatic = listBackups(paths).filter((b) => b.kind === 'automatic');
  let removed = 0;
  for (const old of automatic.slice(retentionCount)) {
    const dir = resolveBackupPath(paths, old.id);
    rmSync(dir, { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}
