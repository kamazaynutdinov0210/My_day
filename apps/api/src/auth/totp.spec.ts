import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_CODE_HASH_PREFIX,
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCode,
  generateTotpSecret,
  hashBackupCode,
  hashCode,
  hotp,
  legacyHashCode,
  normalizeCode,
  totpCode,
  verifyTotp,
} from './totp';

describe('totp utils', () => {
  it('base32 round-trips random secrets', () => {
    const secret = generateTotpSecret();
    expect(secret).toHaveLength(32);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('matches RFC 6238 SHA-1 test vectors (8 digits)', () => {
    // ASCII seed "12345678901234567890" from RFC 6238 Appendix B.
    const seed = Buffer.from('12345678901234567890', 'ascii');
    const secret = base32Encode(seed);
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    // T=59s -> counter 1 -> 94287082 (8-digit); T=1111111109s -> 07081804 (RFC 6238 App. B, SHA-1).
    expect(hotp(secret, 1, 8)).toBe('94287082');
    expect(totpCode(secret, 59_000, 8)).toBe('94287082');
    expect(totpCode(secret, 1_111_111_109_000, 8)).toBe('07081804');
  });

  it('6-digit codes are the low 6 digits of the 8-digit value', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpCode(secret, 59_000)).toBe('287082');
  });

  it('verifyTotp accepts the ±1 window and rejects older codes', () => {
    const secret = generateTotpSecret();
    const at = 1_700_000_000_000;
    const current = totpCode(secret, at);
    const previous = totpCode(secret, at - 30_000);
    const stale = totpCode(secret, at - 60_000);
    expect(verifyTotp(secret, current, { atMs: at })).not.toBeNull();
    expect(verifyTotp(secret, previous, { atMs: at })).not.toBeNull();
    expect(verifyTotp(secret, stale, { atMs: at })).toBeNull();
    expect(verifyTotp(secret, '000000', { atMs: at })).toBeNull();
    expect(verifyTotp(secret, '12x456', { atMs: at })).toBeNull();
  });

  it('verifyTotp rejects replay of an already-accepted counter', () => {
    const secret = generateTotpSecret();
    const at = 1_700_000_000_000;
    const code = totpCode(secret, at);
    const counter = verifyTotp(secret, code, { atMs: at });
    expect(counter).not.toBeNull();
    // Same code again (still inside the window) must not be accepted twice.
    expect(verifyTotp(secret, code, { atMs: at, lastAcceptedCounter: counter as number })).toBeNull();
  });

  it('encrypts/decrypts the secret under env key material', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret, 'test-key-material');
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted, 'test-key-material')).toBe(secret);
    expect(() => decryptTotpSecret(encrypted, 'wrong-key')).toThrow();
  });

  it('backup codes normalize dashes/spaces/case', () => {
    const code = generateBackupCode();
    // F-T1: 80 bits = 16 base32 chars (was 10 chars / ~50 bits).
    expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{8}$/);
    expect(normalizeCode(code)).toHaveLength(16);
    expect(normalizeCode(code.toLowerCase())).toBe(normalizeCode(code));
  });

  it('F-T1: backup-code hashes are keyed HMACs, not unsalted SHA-256', () => {
    const key = 'test-two-factor-encryption-key-material';
    const normalized = normalizeCode(generateBackupCode());
    const stored = hashBackupCode(normalized, key);
    expect(stored.startsWith(BACKUP_CODE_HASH_PREFIX)).toBe(true);
    // Not the offline-brute-forceable legacy digest.
    expect(stored).not.toBe(legacyHashCode(normalized));
    expect(stored).not.toBe(hashCode(normalized));
    expect(stored).not.toContain(normalized);
    // Deterministic (indexed lookup) but key-dependent.
    expect(hashBackupCode(normalized, key)).toBe(stored);
    expect(hashBackupCode(normalized, 'another-server-key-material-000000')).not.toBe(stored);
    expect(hashBackupCode('AAAAAAAAAAAAAAAA', key)).not.toBe(stored);
  });

  it('F-T2: new secrets use the HKDF-derived v2 format and still round-trip', () => {
    const secret = generateTotpSecret();
    const key = 'test-two-factor-encryption-key-material';
    const encrypted = encryptTotpSecret(secret, key);
    expect(encrypted.startsWith('v2:')).toBe(true);
    expect(decryptTotpSecret(encrypted, key)).toBe(secret);
    expect(() => decryptTotpSecret(encrypted, 'wrong-key-material-000000000000')).toThrow();
  });

  it('F-T2: legacy v1 (single SHA-256) ciphertexts still decrypt', () => {
    const secret = generateTotpSecret();
    const key = 'test-two-factor-encryption-key-material';
    // Build a v1 ciphertext exactly as the old code did.
    const legacyKey = createHash('sha256').update(key).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', legacyKey, iv);
    const ct = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const legacy = ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join(':');
    expect(decryptTotpSecret(legacy, key)).toBe(secret);
  });
});
