import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronState = vi.hoisted(() => ({ available: false }));

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => electronState.available,
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (buf: Buffer) => buf.toString('utf8'),
  },
}));

// Imported after the electron mock is registered.
const { loadOrCreateSecureSecrets, saveSecureSecrets } = await import('../src/secure-config');
import type { DataPaths } from '../src/data-dir';

function fakePaths(): DataPaths {
  const settingsDir = mkdtempSync(path.join(tmpdir(), 'myday-secure-test-'));
  return {
    settingsDir,
    secureConfigFile: path.join(settingsDir, 'secure-config.json'),
  } as DataPaths;
}

function fallbackFile(paths: DataPaths): string {
  return path.join(paths.settingsDir, 'local-secrets.json');
}

const secrets = {
  csrfSecret: 'c'.repeat(64),
  totpEncryptionKey: 't'.repeat(64),
  aiApiKey: '',
};

describe('secure-config fallback (F-D5)', () => {
  beforeEach(() => {
    electronState.available = false;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never writes an AI API key in plaintext when the keystore is unavailable', () => {
    const paths = fakePaths();
    expect(() => saveSecureSecrets(paths, { ...secrets, aiApiKey: 'sk-secret-do-not-store' })).toThrow(
      /keystore|plaintext/i,
    );
    const fallback = fallbackFile(paths);
    if (existsSync(fallback)) {
      expect(readFileSync(fallback, 'utf8')).not.toContain('sk-secret-do-not-store');
    }
    expectPathsClean(paths);
  });

  it('warns loudly and stores only stripped non-AI secrets in the fallback', () => {
    const paths = fakePaths();
    saveSecureSecrets(paths, secrets);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('WARNING'));
    const stored = JSON.parse(readFileSync(fallbackFile(paths), 'utf8')) as Record<string, unknown>;
    expect(stored.aiApiKey).toBe('');
    expect(stored.csrfSecret).toBe(secrets.csrfSecret);
  });

  it('discards a legacy plaintext AI key found in an old fallback file', () => {
    const paths = fakePaths();
    mkdirSync(paths.settingsDir, { recursive: true });
    writeFileSync(
      fallbackFile(paths),
      JSON.stringify({ ...secrets, aiApiKey: 'sk-legacy-plaintext' }),
      'utf8',
    );
    const loaded = loadOrCreateSecureSecrets(paths);
    expect(loaded.aiApiKey).toBe('');
    expect(loaded.csrfSecret).toBe(secrets.csrfSecret);
    expect(readFileSync(fallbackFile(paths), 'utf8')).not.toContain('sk-legacy-plaintext');
  });

  it('uses safeStorage when available (AI key never appears literally on disk)', () => {
    electronState.available = true;
    const paths = fakePaths();
    saveSecureSecrets(paths, { ...secrets, aiApiKey: 'sk-encrypted-secret' });
    const stored = readFileSync(paths.secureConfigFile, 'utf8');
    expect(stored).toContain('safeStorage');
    expect(stored).not.toContain('sk-encrypted-secret');
    expect(existsSync(fallbackFile(paths))).toBe(false);
    const loaded = loadOrCreateSecureSecrets(paths);
    expect(loaded.aiApiKey).toBe('sk-encrypted-secret');
  });
});

function expectPathsClean(paths: DataPaths): void {
  expect(existsSync(paths.secureConfigFile)).toBe(false);
}
