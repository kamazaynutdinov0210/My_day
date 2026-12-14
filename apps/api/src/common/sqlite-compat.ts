/**
 * Cross-provider compatibility helpers.
 *
 * The server deployment uses PostgreSQL (prisma/schema.prisma); the desktop
 * application uses SQLite (prisma/desktop/schema.prisma, generated from the
 * PostgreSQL schema). SQLite has no enums, no Json type and no scalar lists,
 * so those columns are String in the desktop schema and JSON-encoded at rest.
 * Services use these helpers to encode/decode at the Prisma boundary so the
 * same code runs correctly against either generated client.
 */

export function isSqliteDatabaseUrl(url: string | undefined): boolean {
  return typeof url === 'string' && url.startsWith('file:');
}

/** Decode a JSON-encoded number array stored as text (SQLite) or a native array (PostgreSQL). */
export function decodeNumberArray(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is number => typeof v === 'number');
  }
  if (typeof value === 'string' && value.length > 0) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is number => typeof v === 'number');
      }
    } catch {
      return [];
    }
  }
  return [];
}

/** Encode a number array for storage: JSON text on SQLite, native array on PostgreSQL. */
export function encodeNumberArray(values: number[], sqlite: boolean): unknown {
  return sqlite ? JSON.stringify(values) : values;
}

/** Decode a JSON value stored as text (SQLite) or natively (PostgreSQL). */
export function decodeJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/** Encode a JSON value for storage: JSON text on SQLite, native value on PostgreSQL. */
export function encodeJsonValue(value: unknown, sqlite: boolean): unknown {
  if (value === null || value === undefined) return value;
  return sqlite ? JSON.stringify(value) : value;
}

/**
 * Case-insensitive `contains` filter. PostgreSQL supports
 * `{ contains, mode: 'insensitive' }`; SQLite's StringFilter has no `mode`,
 * so the desktop build falls back to a case-sensitive contains (documented
 * limitation — desktop data is the user's own, typically typed in one case).
 */
export function containsInsensitive(value: string, sqlite: boolean): { contains: string; mode?: 'insensitive' } {
  return sqlite ? { contains: value } : { contains: value, mode: 'insensitive' };
}
