// Golden result for `rust/app/src/units/notifications.rs` (`workers/notifications/src/index.ts`).
//
// Copies the fixture DB, inserts notifications whose `expiresAt` covers every SQLite storage
// shape (integer ms, real, text, blob, NULL) around a fixed cutoff, runs the worker's
// `prisma.notification.deleteMany({ where: { expiresAt: { lt: cutoff } } })` through the
// SQLite-generated Prisma 5.22 client the desktop bundles, and writes the rows, the SQL and
// params Prisma logged, the count and the deleted ids to `prisma-delete.json`.
//
// Regenerate (from the repo root):  node rust/app/tests/notifications/prisma-delete.mjs
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const api = new URL('../../../../apps/desktop/resources-stage/api/package.json', import.meta.url);
const require = createRequire(api);
const { PrismaClient } = require('@prisma/client');
const version = require('@prisma/client/package.json').version;
const fixture = fileURLToPath(new URL('../../../fixtures/data/myday.db', import.meta.url));

const CUTOFF = '2026-12-23T04:26:40.000Z';
const CUT = Date.parse(CUTOFF); // 1798000000000

// [id, stored value]: { int } | { real } | { text } | { blob: hex } | null.
const ROWS = [
  ['x-int-past', { int: CUT - 1 }],
  ['x-int-equal', { int: CUT }],
  ['x-int-future', { int: CUT + 1 }],
  ['x-int-zero', { int: 0 }],
  ['x-int-negative', { int: -5 }],
  ['x-int-seconds', { int: 1700000000 }],
  ['x-int-max', { int: '9223372036854775807' }],
  ['x-int-min', { int: '-9223372036854775808' }],
  ['x-null', null],
  ['x-real-past', { real: CUT - 0.5 }],
  ['x-real-equal', { real: CUT }],
  ['x-real-future', { real: CUT + 0.5 }],
  ['x-real-huge', { real: 1e300 }],
  ['x-real-tiny', { real: -1e300 }],
  ['x-text-iso-past', { text: '2020-01-01T00:00:00.000Z' }],
  ['x-text-iso-future', { text: '2099-01-01T00:00:00.000Z' }],
  ['x-text-sqlite-past', { text: '2020-01-01 00:00:00' }],
  ['x-text-digits-past', { text: '1700000000000' }],
  ['x-text-digits-future', { text: '4000000000000' }],
  ['x-text-digits-spaced', { text: ' 1700000000000 ' }],
  ['x-text-real-past', { text: '1.7e12' }],
  ['x-text-garbage', { text: 'garbage' }],
  ['x-text-empty', { text: '' }],
  ['x-blob', { blob: '0102' }],
  ['x-blob-empty', { blob: '' }],
];

function sqlValue(v) {
  if (v === null) return null;
  if ('int' in v) return BigInt(v.int);
  if ('real' in v) return v.real;
  if ('text' in v) return v.text;
  return Buffer.from(v.blob, 'hex');
}

const dir = mkdtempSync(join(tmpdir(), 'myday-notifications-'));
const file = join(dir, 'myday.db');
copyFileSync(fixture, file);

const db = new DatabaseSync(file);
const userId = db.prepare('SELECT userId FROM notifications LIMIT 1').get().userId;
const insert = db.prepare(
  'INSERT INTO notifications (id, userId, type, title, message, createdAt, expiresAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
);
for (const [id, value] of ROWS) insert.run(id, userId, 'SYSTEM', 't', 'm', CUT - 10_000, sqlValue(value));
const before = db.prepare('SELECT id FROM notifications ORDER BY id').all().map((r) => r.id);
db.close();

const queries = [];
const prisma = new PrismaClient({
  datasources: { db: { url: `file:${file}` } },
  log: [{ emit: 'event', level: 'query' }],
});
prisma.$on('query', (e) => queries.push({ sql: e.query, params: e.params }));
const result = await prisma.notification.deleteMany({ where: { expiresAt: { lt: new Date(CUTOFF) } } });
await prisma.$disconnect();

const check = new DatabaseSync(file);
const after = new Set(check.prepare('SELECT id FROM notifications').all().map((r) => r.id));
check.close();
rmSync(dir, { recursive: true, force: true });

const out = {
  prisma: version,
  cutoff: CUTOFF,
  cutoffMs: CUT,
  rows: ROWS.map(([id, value]) => ({ id, value })),
  queries,
  count: result.count,
  deleted: before.filter((id) => !after.has(id)),
};
writeFileSync(new URL('./prisma-delete.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`count ${out.count}; deleted ${out.deleted.join(', ')}`);
