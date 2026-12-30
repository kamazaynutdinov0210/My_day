import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The desktop data directory is the single home for all local user data:
 * SQLite database, backups, exports, analytics reports, attachments, AI
 * conversation history, logs, cache and settings. It is never inside the
 * installation directory and never in a temp folder.
 */

export const DATA_SUBDIRS = [
  'database',
  'backups/automatic',
  'backups/manual',
  'exports/tasks',
  'exports/projects',
  'exports/calendar',
  'exports/notes',
  'exports/analytics',
  'exports/full-backups',
  'analytics/daily',
  'analytics/weekly',
  'analytics/monthly',
  'analytics/productivity',
  'analytics/habits',
  'analytics/time-tracking',
  'analytics/reports',
  'attachments/notes',
  'attachments/tasks',
  'attachments/projects',
  'ai/conversation-history',
  'ai/generated-reports',
  'logs/application',
  'logs/errors',
  'cache',
  'settings',
] as const;

export interface DataPaths {
  root: string;
  databaseDir: string;
  databaseFile: string;
  databaseMetadataFile: string;
  backupsDir: string;
  manualBackupsDir: string;
  automaticBackupsDir: string;
  attachmentsDir: string;
  settingsDir: string;
  secureConfigFile: string;
  aiConfigFile: string;
  logsDir: string;
  cacheDir: string;
}

export function localAppDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.LOCALAPPDATA) return env.LOCALAPPDATA;
  return path.join(homedir(), 'AppData', 'Local');
}

export function defaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(localAppDataDir(env), 'MyDay', 'Data');
}

/** Pointer file that remembers a user-chosen (non-default) data location. */
export function dataLocationPointerFile(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(localAppDataDir(env), 'MyDay', 'data-location.json');
}

function readPointer(pointerFile: string): string | null {
  try {
    if (!existsSync(pointerFile)) return null;
    const parsed = JSON.parse(readFileSync(pointerFile, 'utf8')) as { dataDir?: unknown };
    if (typeof parsed.dataDir === 'string' && path.isAbsolute(parsed.dataDir)) {
      return parsed.dataDir;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.MYDAY_DATA_DIR?.trim();
  if (override) return path.resolve(override);
  return readPointer(dataLocationPointerFile(env)) ?? defaultDataDir(env);
}

export function rememberDataDir(dataDir: string, env: NodeJS.ProcessEnv = process.env): void {
  const pointerFile = dataLocationPointerFile(env);
  mkdirSync(path.dirname(pointerFile), { recursive: true });
  writeFileSync(pointerFile, `${JSON.stringify({ dataDir: path.resolve(dataDir) }, null, 2)}\n`, 'utf8');
}

export function dataPaths(root: string): DataPaths {
  const databaseDir = path.join(root, 'database');
  const backupsDir = path.join(root, 'backups');
  const settingsDir = path.join(root, 'settings');
  return {
    root,
    databaseDir,
    databaseFile: path.join(databaseDir, 'myday.db'),
    databaseMetadataFile: path.join(databaseDir, 'database-metadata.json'),
    backupsDir,
    manualBackupsDir: path.join(backupsDir, 'manual'),
    automaticBackupsDir: path.join(backupsDir, 'automatic'),
    attachmentsDir: path.join(root, 'attachments'),
    settingsDir,
    secureConfigFile: path.join(settingsDir, 'secure-config.json'),
    aiConfigFile: path.join(settingsDir, 'ai-config.json'),
    logsDir: path.join(root, 'logs'),
    cacheDir: path.join(root, 'cache'),
  };
}

/** Create the full folder skeleton (idempotent) and the metadata file. */
export function ensureDataDir(root: string, appVersion: string): DataPaths {
  const paths = dataPaths(root);
  for (const sub of DATA_SUBDIRS) {
    mkdirSync(path.join(root, sub), { recursive: true });
  }
  if (!existsSync(paths.databaseMetadataFile)) {
    writeFileSync(
      paths.databaseMetadataFile,
      `${JSON.stringify(
        {
          appVersion,
          database: 'sqlite',
          schemaVersion: '20261213000000_init',
          createdAt: new Date().toISOString(),
          lastIntegrityCheckAt: null,
          lastBackupAt: null,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }
  return paths;
}
