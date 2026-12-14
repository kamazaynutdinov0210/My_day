import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DataPaths } from './data-dir';

export interface BackupConfig {
  automaticEnabled: boolean;
  interval: 'daily' | 'weekly';
  retentionCount: number;
}

export const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  automaticEnabled: true,
  interval: 'daily',
  retentionCount: 14,
};

function configFile(paths: DataPaths): string {
  return path.join(paths.settingsDir, 'backup-config.json');
}

export function loadBackupConfig(paths: DataPaths): BackupConfig {
  try {
    if (!existsSync(configFile(paths))) return { ...DEFAULT_BACKUP_CONFIG };
    const raw = JSON.parse(readFileSync(configFile(paths), 'utf8')) as Partial<BackupConfig>;
    return {
      automaticEnabled: raw.automaticEnabled !== false,
      interval: raw.interval === 'weekly' ? 'weekly' : 'daily',
      retentionCount:
        typeof raw.retentionCount === 'number' && Number.isFinite(raw.retentionCount)
          ? Math.min(100, Math.max(1, Math.floor(raw.retentionCount)))
          : DEFAULT_BACKUP_CONFIG.retentionCount,
    };
  } catch {
    return { ...DEFAULT_BACKUP_CONFIG };
  }
}

export function saveBackupConfig(paths: DataPaths, config: BackupConfig): BackupConfig {
  const next: BackupConfig = {
    automaticEnabled: config.automaticEnabled !== false,
    interval: config.interval === 'weekly' ? 'weekly' : 'daily',
    retentionCount: Math.min(100, Math.max(1, Math.floor(config.retentionCount) || DEFAULT_BACKUP_CONFIG.retentionCount)),
  };
  writeFileSync(configFile(paths), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}
