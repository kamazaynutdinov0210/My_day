import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKUP_CONFIG, loadBackupConfig, saveBackupConfig } from '../src/backup-config';
import { ensureDataDir } from '../src/data-dir';

function tempDataDir() {
  return ensureDataDir(mkdtempSync(path.join(tmpdir(), 'myday-desktop-test-')), '0.1.0-test');
}

function writeConfig(paths: ReturnType<typeof tempDataDir>, value: unknown): void {
  writeFileSync(path.join(paths.settingsDir, 'backup-config.json'), JSON.stringify(value), 'utf8');
}

describe('backup configuration', () => {
  it('returns defaults when the file is missing', () => {
    expect(loadBackupConfig(tempDataDir())).toEqual(DEFAULT_BACKUP_CONFIG);
  });

  it('clamps untrusted retention and normalises values on load', () => {
    const paths = tempDataDir();
    writeConfig(paths, { automaticEnabled: false, interval: 'weekly', retentionCount: 0 });
    expect(loadBackupConfig(paths)).toEqual({
      automaticEnabled: false,
      interval: 'weekly',
      retentionCount: 1,
    });

    writeConfig(paths, { automaticEnabled: 'yes', interval: 'hourly', retentionCount: 9999 });
    expect(loadBackupConfig(paths)).toEqual({
      automaticEnabled: true,
      interval: 'daily',
      retentionCount: 100,
    });
  });

  it('writes a normalised configuration that reloads identically', () => {
    const paths = tempDataDir();
    const saved = saveBackupConfig(paths, {
      automaticEnabled: false,
      interval: 'weekly',
      retentionCount: 3.9,
    });
    expect(saved).toEqual({ automaticEnabled: false, interval: 'weekly', retentionCount: 3 });
    expect(loadBackupConfig(paths)).toEqual(saved);
  });

  it('falls back to defaults when the file is corrupt', () => {
    const paths = tempDataDir();
    writeFileSync(path.join(paths.settingsDir, 'backup-config.json'), 'not json', 'utf8');
    expect(loadBackupConfig(paths)).toEqual(DEFAULT_BACKUP_CONFIG);
  });
});
