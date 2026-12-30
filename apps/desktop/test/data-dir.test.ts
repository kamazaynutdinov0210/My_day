import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DATA_SUBDIRS,
  defaultDataDir,
  dataLocationPointerFile,
  ensureDataDir,
  resolveDataDir,
} from '../src/data-dir';

function tempRoot(): string {
  return mkdtempSync(path.join(tmpdir(), 'myday-desktop-test-'));
}

describe('data directory resolution', () => {
  it('defaults to %LOCALAPPDATA%\\MyDay\\Data', () => {
    const localAppData = tempRoot();
    const env = { LOCALAPPDATA: localAppData } as NodeJS.ProcessEnv;
    expect(defaultDataDir(env)).toBe(path.join(localAppData, 'MyDay', 'Data'));
    expect(resolveDataDir(env)).toBe(path.join(localAppData, 'MyDay', 'Data'));
  });

  it('honours an explicit MYDAY_DATA_DIR override', () => {
    const localAppData = tempRoot();
    const chosen = tempRoot();
    const env = { LOCALAPPDATA: localAppData, MYDAY_DATA_DIR: ` ${chosen} ` } as NodeJS.ProcessEnv;
    expect(resolveDataDir(env)).toBe(path.resolve(chosen));
  });

  it('uses the remembered pointer and ignores a corrupt one', () => {
    const localAppData = tempRoot();
    const chosen = tempRoot();
    const env = { LOCALAPPDATA: localAppData } as NodeJS.ProcessEnv;
    const pointer = dataLocationPointerFile(env);
    mkdirSync(path.dirname(pointer), { recursive: true });
    writeFileSync(pointer, JSON.stringify({ dataDir: chosen }), 'utf8');
    expect(resolveDataDir(env)).toBe(path.resolve(chosen));

    writeFileSync(pointer, '{ not json', 'utf8');
    expect(resolveDataDir(env)).toBe(path.join(localAppData, 'MyDay', 'Data'));
  });

  it('ignores a relative pointer so data never silently lands in a cwd', () => {
    const localAppData = tempRoot();
    const env = { LOCALAPPDATA: localAppData } as NodeJS.ProcessEnv;
    const pointer = dataLocationPointerFile(env);
    mkdirSync(path.dirname(pointer), { recursive: true });
    writeFileSync(pointer, JSON.stringify({ dataDir: 'relative/path' }), 'utf8');
    expect(resolveDataDir(env)).toBe(path.join(localAppData, 'MyDay', 'Data'));
  });
});

describe('data folder skeleton', () => {
  it('creates every subfolder and metadata once, without overwriting', () => {
    const root = tempRoot();
    const paths = ensureDataDir(root, '0.1.0-test');
    const metadata = JSON.parse(readFileSync(paths.databaseMetadataFile, 'utf8')) as Record<string, unknown>;

    expect(metadata.database).toBe('sqlite');
    expect(metadata.schemaVersion).toBe('20261213000000_init');
    expect(metadata.appVersion).toBe('0.1.0-test');

    for (const sub of DATA_SUBDIRS) {
      expect(existsSync(path.join(root, sub))).toBe(true);
    }

    ensureDataDir(root, '9.9.9');
    const again = JSON.parse(readFileSync(paths.databaseMetadataFile, 'utf8')) as Record<string, unknown>;
    expect(again.appVersion).toBe('0.1.0-test');
    expect(again.createdAt).toBe(metadata.createdAt);
  });
});
