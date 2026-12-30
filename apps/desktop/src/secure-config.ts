import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { DataPaths } from './data-dir';

/**
 * Per-install secrets (CSRF secret, TOTP encryption key, AI API key).
 *
 * On Windows these are encrypted with Electron `safeStorage` (DPAPI) and only
 * ever leave the main process as environment variables for the local API
 * child process. Plaintext secrets are never written to disk, logs, backups
 * or the renderer.
 *
 * F-D5: where the OS keystore is unavailable the app warns loudly and keeps
 * only the non-AI secrets (CSRF/TOTP) in a profile-local fallback file; the
 * AI API key is NEVER written in plaintext there — saving one without a
 * keystore throws instead, and a legacy plaintext AI key found in an old
 * fallback file is discarded on load (the user simply re-enters it).
 */
export interface SecureSecrets {
  csrfSecret: string;
  totpEncryptionKey: string;
  aiApiKey: string;
}

interface SecureConfigFile {
  version: 1;
  encryption: 'safeStorage' | 'plaintext-fallback';
  payload: string;
}

function fallbackFile(paths: DataPaths): string {
  return path.join(paths.settingsDir, 'local-secrets.json');
}

function newSecrets(): SecureSecrets {
  return {
    csrfSecret: randomBytes(32).toString('hex'),
    totpEncryptionKey: randomBytes(32).toString('hex'),
    aiApiKey: '',
  };
}

export function saveSecureSecrets(paths: DataPaths, secrets: SecureSecrets): void {
  const payload = JSON.stringify(secrets);
  if (safeStorage.isEncryptionAvailable()) {
    const file: SecureConfigFile = {
      version: 1,
      encryption: 'safeStorage',
      payload: safeStorage.encryptString(payload).toString('base64'),
    };
    writeFileSync(paths.secureConfigFile, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    return;
  }
  // F-D5: no OS keystore. Warn loudly, refuse to persist an AI key in
  // plaintext, and strip it from anything the fallback does store.
  if (secrets.aiApiKey) {
    throw new Error(
      'Refusing to store the AI API key: the OS keystore is unavailable, so it cannot be encrypted. ' +
        'Fix the keystore (or run on a system with DPAPI available) and try again.',
    );
  }
  console.error(
    '[secure-config] WARNING: the OS keystore (safeStorage/DPAPI) is unavailable. ' +
      'CSRF/TOTP secrets are being stored in a plaintext fallback file inside your profile folder, ' +
      'and no AI API key will be stored. This is less secure than the normal encrypted storage.',
  );
  const stripped: SecureSecrets = { ...secrets, aiApiKey: '' };
  writeFileSync(fallbackFile(paths), `${JSON.stringify(stripped, null, 2)}\n`, 'utf8');
}

export function loadOrCreateSecureSecrets(paths: DataPaths): SecureSecrets {
  if (existsSync(paths.secureConfigFile)) {
    try {
      const file = JSON.parse(readFileSync(paths.secureConfigFile, 'utf8')) as SecureConfigFile;
      if (file.encryption === 'safeStorage' && safeStorage.isEncryptionAvailable()) {
        const decrypted = safeStorage.decryptString(Buffer.from(file.payload, 'base64'));
        return { aiApiKey: '', ...JSON.parse(decrypted) };
      }
    } catch {
      // Keystore unavailable/corrupt for this profile: fall through to the
      // fallback store or fresh secrets instead of refusing to start. The
      // user may need to sign in again and re-enter any AI key/TOTP setup.
    }
  }
  const fb = fallbackFile(paths);
  if (existsSync(fb)) {
    const parsed = JSON.parse(readFileSync(fb, 'utf8')) as Partial<SecureSecrets>;
    // F-D5: a legacy fallback may contain a plaintext AI key. Never
    // resurrect it — discard it (re-saving below rewrites the file without
    // it, or encrypts the stripped secrets if a keystore is now available).
    if (parsed.aiApiKey) {
      console.error(
        '[secure-config] WARNING: found a plaintext fallback AI API key from an older version and discarded it. ' +
          'Please re-enter your AI API key in Settings.',
      );
    }
    const secrets: SecureSecrets = {
      csrfSecret: parsed.csrfSecret ?? randomBytes(32).toString('hex'),
      totpEncryptionKey: parsed.totpEncryptionKey ?? randomBytes(32).toString('hex'),
      aiApiKey: '',
    };
    saveSecureSecrets(paths, secrets);
    return secrets;
  }
  const secrets = newSecrets();
  saveSecureSecrets(paths, secrets);
  return secrets;
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  return key.length > 4 ? `••••••••${key.slice(-4)}` : '••••••••';
}
