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
 * or the renderer. Where the OS keystore is unavailable (some headless test
 * environments) a plaintext fallback file is used so the app still runs; the
 * data folder is inside the user's profile either way.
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
  writeFileSync(fallbackFile(paths), `${JSON.stringify(JSON.parse(payload) as SecureSecrets, null, 2)}\n`, 'utf8');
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
    const secrets: SecureSecrets = {
      csrfSecret: parsed.csrfSecret ?? randomBytes(32).toString('hex'),
      totpEncryptionKey: parsed.totpEncryptionKey ?? randomBytes(32).toString('hex'),
      aiApiKey: parsed.aiApiKey ?? '',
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
