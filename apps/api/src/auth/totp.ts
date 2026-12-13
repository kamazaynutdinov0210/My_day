import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Minimal RFC 4226/6238 TOTP implementation (V2-05) — no new dependency.
 * Secrets are 20 random bytes, base32-encoded for authenticator apps.
 * At rest the secret is AES-256-GCM encrypted under a key derived from
 * TWO_FACTOR_ENCRYPTION_KEY (see encryptTotpSecret).
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotp(secretBase32: string, counter: number, digits = 6): string {
  const key = base32Decode(secretBase32);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', key).update(counterBuffer).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) | ((mac[offset + 1] & 0xff) << 16) | ((mac[offset + 2] & 0xff) << 8) | (mac[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totpCounter(atMs: number, periodSeconds = 30): number {
  return Math.floor(atMs / 1000 / periodSeconds);
}

export function totpCode(secretBase32: string, atMs: number, digits = 6): string {
  return hotp(secretBase32, totpCounter(atMs), digits);
}

/**
 * Verify a code against the ±1 window. Returns the matched counter only when
 * it is newer than `lastAcceptedCounter` (replay protection: each counter can
 * be accepted at most once), otherwise null.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  opts: { atMs?: number; window?: number; lastAcceptedCounter?: number } = {},
): number | null {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;
  const now = opts.atMs ?? Date.now();
  const window = opts.window ?? 1;
  const last = opts.lastAcceptedCounter ?? -1;
  const current = totpCounter(now);
  for (let offset = -window; offset <= window; offset++) {
    const counter = current + offset;
    if (counter <= last || counter < 0) continue;
    const expected = Buffer.from(hotp(secretBase32, counter));
    const actual = Buffer.from(normalized);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      return counter;
    }
  }
  return null;
}

export function otpauthUri(secretBase32: string, accountEmail: string, issuer = 'My Day'): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Normalize a user-typed code (TOTP digits or backup code) for comparison/hashing. */
export function normalizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

export function hashCode(normalizedCode: string): string {
  return createHash('sha256').update(normalizedCode).digest('hex');
}

/** Generate one-time backup codes in `XXXX-XXXXXX` display form (10 chars). */
export function generateBackupCode(): string {
  const raw = base32Encode(randomBytes(8)).slice(0, 10);
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

const ENC_VERSION = 'v1';

function deriveKey(keyMaterial: string): Buffer {
  return createHash('sha256').update(keyMaterial).digest();
}

/** AES-256-GCM encrypt a TOTP secret. Key material comes from the environment only. */
export function encryptTotpSecret(secretBase32: string, keyMaterial: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(keyMaterial), iv);
  const ct = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENC_VERSION, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join(':');
}

export function decryptTotpSecret(encrypted: string, keyMaterial: string): string {
  const [version, ivB64, tagB64, ctB64] = encrypted.split(':');
  if (version !== ENC_VERSION || !ivB64 || !tagB64 || !ctB64) {
    throw new Error('Unsupported TOTP secret format');
  }
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(keyMaterial), Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]).toString('utf8');
}
