import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCode,
  generateTotpSecret,
  hotp,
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
    expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{6}$/);
    expect(normalizeCode(code)).toHaveLength(10);
    expect(normalizeCode(code.toLowerCase())).toBe(normalizeCode(code));
  });
});
