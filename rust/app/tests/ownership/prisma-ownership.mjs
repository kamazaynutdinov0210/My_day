// Golden result for `rust/app/src/units/ownership.rs` (`apps/api/src/common/ownership.service.ts`).
//
// Runs the real compiled `OwnershipService` the desktop bundles
// (`apps/desktop/resources-stage/api/dist/common/ownership.service.js`, same logic as the source)
// on a seeded copy of the fixture DB, through the SQLite-generated Prisma 5.22 client of the same
// bundle. For every case it writes the outcome (resolved, or the thrown exception's status and
// `getResponse()`), and the SQL and params Prisma logged, to `prisma-ownership.json`. It also
// measures which error `assertOwned`'s `Promise.all` rejects with when several checks fail.
//
// Regenerate (from the repo root):  node rust/app/tests/ownership/prisma-ownership.mjs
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
const { OwnershipService } = require('./dist/common/ownership.service.js');
const fixture = fileURLToPath(new URL('../../../fixtures/data/myday.db', import.meta.url));

const U1 = 'clh000000000000000000001';
const U2 = 'clh000000000000000000002';
const U3 = 'clh000000000000000000003';
const T1 = 'clh000000000000000000201'; // U1's task
const T4 = 'clh000000000000000000204'; // U2's task
const E1 = 'clh000000000000000000701'; // U1's event
const P1 = 'clh000000000000000000101'; // members: U1 OWNER, U2 EDITOR, U3 VIEWER
const P2 = 'clh000000000000000000102'; // owned by U1, no member rows
const P3 = 'clh000000000000000000103'; // members: U2 OWNER
const G1 = 'clh000000000000000000301'; // U1's tags
const G2 = 'clh000000000000000000302';
const G3 = 'clh000000000000000000303'; // U2's tag

// Seeded ids that probe text comparison: case, Unicode normalization, LIKE metacharacters,
// astral characters, an embedded NUL.
const ODD_IDS = ['Clh-Case-Id', 'caf\u00e9', 'a%_b', '\u{1F600}', 'x\u0000y'];
const BULK = 250001; // U1 tags `bulk-000000` … `bulk-250000`
const bulk = (i) => `bulk-${String(i).padStart(6, '0')}`;

/** A tag list: `head`, then `owned` bulk ids each `repeat` times (in a row), then `tail`. */
function tagList({ head = [], owned = 0, repeat = 1, tail = [] }) {
  const out = [...head];
  for (let i = 0; i < owned; i++) for (let r = 0; r < repeat; r++) out.push(bulk(i));
  return out.concat(tail);
}

const big = (owned, more = {}) => ({ list: { owned, ...more } });

// [name, method, args]. Tag lists are `{ list: tagList spec }` so the golden stays small.
const CASES = [
  ['task owned', 'assertOwnedTask', [U1, T1]],
  ['task of another user', 'assertOwnedTask', [U1, T4]],
  ['task missing', 'assertOwnedTask', [U1, 'clh0000000000000000missing']],
  ['task id upper case', 'assertOwnedTask', [U1, T1.toUpperCase()]],
  ['task user upper case', 'assertOwnedTask', [U1.toUpperCase(), T1]],
  ['task id trailing space', 'assertOwnedTask', [U1, `${T1} `]],
  ['task id empty', 'assertOwnedTask', [U1, '']],
  ['task user empty', 'assertOwnedTask', ['', T1]],
  ['task odd id exact case', 'assertOwnedTask', [U1, 'Clh-Case-Id']],
  ['task odd id lower case', 'assertOwnedTask', [U1, 'clh-case-id']],
  ['task NFC id', 'assertOwnedTask', [U1, 'caf\u00e9']],
  ['task NFD id', 'assertOwnedTask', [U1, 'cafe\u0301']],
  ['task LIKE id exact', 'assertOwnedTask', [U1, 'a%_b']],
  ['task LIKE id pattern', 'assertOwnedTask', [U1, 'aXYb']],
  ['task astral id', 'assertOwnedTask', [U1, '\u{1F600}']],
  ['task NUL id', 'assertOwnedTask', [U1, 'x\u0000y']],
  ['task NUL id prefix', 'assertOwnedTask', [U1, 'x']],
  ['event owned', 'assertOwnedEvent', [U1, E1]],
  ['event of another user', 'assertOwnedEvent', [U2, E1]],
  ['event missing', 'assertOwnedEvent', [U1, 'clh0000000000000000missing']],
  ['event id upper case', 'assertOwnedEvent', [U1, E1.toUpperCase()]],
  ['event odd id', 'assertOwnedEvent', [U1, 'Clh-Case-Id']],
  ['event task id', 'assertOwnedEvent', [U1, T1]],
  ['project owner member', 'assertProjectMembership', [U1, P1]],
  ['project editor member', 'assertProjectMembership', [U2, P1]],
  ['project viewer member', 'assertProjectMembership', [U3, P1]],
  ['project owner without member row', 'assertProjectMembership', [U1, P2]],
  ['project of another user', 'assertProjectMembership', [U1, P3]],
  ['project missing', 'assertProjectMembership', [U1, 'clh0000000000000000missing']],
  ['project id upper case', 'assertProjectMembership', [U1, P1.toUpperCase()]],
  ['project member row id', 'assertProjectMembership', [U1, 'clh000000000000000001001']],
  ['project odd id', 'assertProjectMembership', [U1, 'Clh-Case-Id']],
  ['tags empty', 'assertOwnedTags', [U1, []]],
  ['tags owned', 'assertOwnedTags', [U1, [G1, G2]]],
  ['tags duplicate', 'assertOwnedTags', [U1, [G1, G1, G2, G1]]],
  ['tags one foreign', 'assertOwnedTags', [U1, [G1, G3]]],
  ['tags only foreign', 'assertOwnedTags', [U1, [G3]]],
  ['tags owned by other user', 'assertOwnedTags', [U2, [G3]]],
  ['tags missing', 'assertOwnedTags', [U1, [G1, 'clh0000000000000000missing']]],
  ['tags duplicate missing', 'assertOwnedTags', [U1, [G1, G1, 'nope', 'nope']]],
  ['tags upper case', 'assertOwnedTags', [U1, [G1.toUpperCase()]]],
  ['tags odd id exact', 'assertOwnedTags', [U1, ['Clh-Case-Id']]],
  ['tags odd id both cases', 'assertOwnedTags', [U1, ['Clh-Case-Id', 'clh-case-id']]],
  ['tags NFC and NFD', 'assertOwnedTags', [U1, ['caf\u00e9', 'cafe\u0301']]],
  ['tags NFC twice', 'assertOwnedTags', [U1, ['caf\u00e9', 'caf\u00e9']]],
  ['tags odd ids all', 'assertOwnedTags', [U1, ODD_IDS]],
  ['tags NUL prefix', 'assertOwnedTags', [U1, ['x']]],
  ['tags empty string', 'assertOwnedTags', [U1, ['']]],
  ['tags 998', 'assertOwnedTags', [U1, big(998)]],
  ['tags 999', 'assertOwnedTags', [U1, big(999)]],
  ['tags 1000', 'assertOwnedTags', [U1, big(1000)]],
  ['tags 1001', 'assertOwnedTags', [U1, big(1001)]],
  ['tags 999 + missing', 'assertOwnedTags', [U1, big(999, { tail: ['nope'] })]],
  // 32763 ids + 3 binds is the most one statement carries in the Rust port (SQLx's SQLite).
  ['tags 32763', 'assertOwnedTags', [U1, big(32763)]],
  ['tags 32764', 'assertOwnedTags', [U1, big(32764)]],
  ['tags 32765', 'assertOwnedTags', [U1, big(32765)]],
  ['tags 32766', 'assertOwnedTags', [U1, big(32766)]],
  ['tags 32767', 'assertOwnedTags', [U1, big(32767)]],
  ['tags 40000', 'assertOwnedTags', [U1, big(40000)]],
  ['tags 40000 + missing', 'assertOwnedTags', [U1, big(40000, { tail: ['nope'] })]],
  ['tags missing + 40000', 'assertOwnedTags', [U1, big(40000, { head: ['nope'] })]],
  ['tags 40000 + foreign', 'assertOwnedTags', [U1, big(40000, { tail: [G3] })]],
  ['tags 40000 twice each', 'assertOwnedTags', [U1, big(40000, { repeat: 2 })]],
  ['tags 20000 x3 + missing', 'assertOwnedTags', [U1, big(20000, { repeat: 3, tail: ['nope'] })]],
  ['tags 40000 as other user', 'assertOwnedTags', [U2, big(40000)]],
  // SQLite's bundled SQLITE_MAX_VARIABLE_NUMBER is 250000: userId + ids + LIMIT + OFFSET.
  ['tags 249997', 'assertOwnedTags', [U1, big(249997)]],
  ['tags 249998', 'assertOwnedTags', [U1, big(249998)]],
  ['tags 250001', 'assertOwnedTags', [U1, big(250001)]],
  ['owned none', 'assertOwned', [U1, {}]],
  ['owned empty strings', 'assertOwned', [U1, { taskId: '', eventId: '', projectId: '' }]],
  ['owned all', 'assertOwned', [U1, { taskId: T1, eventId: E1, projectId: P1 }]],
  ['owned task only foreign', 'assertOwned', [U1, { taskId: T4 }]],
  ['owned event foreign', 'assertOwned', [U2, { eventId: E1 }]],
  ['owned project foreign', 'assertOwned', [U1, { projectId: P3 }]],
  ['owned task foreign rest ok', 'assertOwned', [U1, { taskId: T4, eventId: E1, projectId: P1 }]],
  ['owned project foreign rest ok', 'assertOwned', [U1, { taskId: T1, eventId: E1, projectId: P3 }]],
  ['owned empty task skips', 'assertOwned', [U1, { taskId: '', projectId: P1 }]],
];

// Several failing checks at once: `Promise.all` rejects with whichever rejects first in time.
const RACES = [
  ['task+event+project', U1, { taskId: T4, eventId: 'nope', projectId: P3 }],
  ['task+event', U1, { taskId: T4, eventId: 'nope' }],
  ['task+project', U1, { taskId: T4, projectId: P3 }],
  ['event+project', U1, { eventId: 'nope', projectId: P3 }],
];
const RACE_SEQUENTIAL = 1000;
const RACE_BATCHES = 50;
const RACE_BATCH_SIZE = 20;

function resolveArgs(args) {
  return args.map((a) => (a && typeof a === 'object' && 'list' in a ? tagList(a.list) : a));
}

const IN_LIST = /IN \((\?,)*\?\)/g;
function shape(sql) {
  return sql.replace(IN_LIST, (m) => `IN (?×${(m.match(/\?/g) ?? []).length})`);
}

function outcome(error) {
  if (error === undefined) return { ok: true };
  if (typeof error?.getStatus === 'function') {
    return { status: error.getStatus(), response: error.getResponse() };
  }
  return { unknown: String(error?.message ?? error) };
}

const dir = mkdtempSync(join(tmpdir(), 'myday-ownership-'));
const file = join(dir, 'myday.db');
copyFileSync(fixture, file);

const db = new DatabaseSync(file);
const NOW = 1798000000000;
db.exec('BEGIN');
const task = db.prepare('INSERT INTO tasks (id, userId, title, updatedAt) VALUES (?, ?, ?, ?)');
const event = db.prepare(
  'INSERT INTO calendar_events (id, userId, title, startAt, endAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
);
const tag = db.prepare('INSERT INTO tags (id, userId, name) VALUES (?, ?, ?)');
const project = db.prepare('INSERT INTO projects (id, ownerId, name, updatedAt) VALUES (?, ?, ?, ?)');
const member = db.prepare('INSERT INTO project_members (id, projectId, userId) VALUES (?, ?, ?)');
for (const [i, id] of ODD_IDS.entries()) {
  task.run(id, U1, `odd ${i}`, NOW);
  event.run(id, U1, `odd ${i}`, NOW, NOW, NOW);
  tag.run(id, U1, `odd ${i}`);
  project.run(id, U1, `odd ${i}`, NOW);
  member.run(`member-odd-${i}`, id, U1);
}
for (let i = 0; i < BULK; i++) tag.run(bulk(i), U1, bulk(i));
db.exec('COMMIT');
db.close();

let queries = [];
// A bare client: `PrismaService`'s PRAGMAs (synchronous, busy_timeout) do not change reads.
const prisma = new PrismaClient({
  datasources: { db: { url: `file:${file}` } },
  log: [{ emit: 'event', level: 'query' }],
});
prisma.$on('query', (e) => queries.push({ sql: e.query, params: e.params }));
const service = new OwnershipService(prisma);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(method, args, settle = true) {
  queries = [];
  let error;
  try {
    await service[method](...args);
  } catch (e) {
    error = e;
  }
  // `Promise.all` rejects before the other checks finish: let them log too.
  if (settle) await sleep(50);
  const logged = queries.map((q) => {
    const shaped = shape(q.sql);
    // Prisma prints string params raw: a NUL in an id makes the log invalid JSON. (No case has
    // an id with `"` or `\`, which would need more than this.)
    const params = JSON.parse(
      q.params.replace(/[\u0000-\u001f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`),
    );
    return params.length <= 8
      ? { sql: shaped, params }
      : { sql: shaped, paramCount: params.length, head: params.slice(0, 2), tail: params.slice(-2) };
  });
  return { outcome: outcome(error), queries: logged };
}

await prisma.$connect();
const cases = [];
for (const [name, method, args] of CASES) {
  const r = await run(method, resolveArgs(args));
  cases.push({ name, method, args, ...r });
}

const races = [];
for (const [name, userId, ids] of RACES) {
  const sequential = {};
  for (let i = 0; i < RACE_SEQUENTIAL; i++) {
    const { outcome: o } = await run('assertOwned', [userId, ids], false);
    const key = o.response?.message ?? JSON.stringify(o);
    sequential[key] = (sequential[key] ?? 0) + 1;
  }
  const concurrent = {};
  for (let b = 0; b < RACE_BATCHES; b++) {
    const settled = await Promise.allSettled(
      Array.from({ length: RACE_BATCH_SIZE }, () => service.assertOwned(userId, ids)),
    );
    for (const s of settled) {
      const o = outcome(s.status === 'rejected' ? s.reason : undefined);
      const key = o.response?.message ?? JSON.stringify(o);
      concurrent[key] = (concurrent[key] ?? 0) + 1;
    }
  }
  await sleep(200); // stragglers of the batches above
  const one = await run('assertOwned', [userId, ids]);
  races.push({ name, userId, ids, queries: one.queries, sequential, concurrent });
}
await prisma.$disconnect();
rmSync(dir, { recursive: true, force: true });

const out = {
  prisma: version,
  oddIds: ODD_IDS,
  bulk: BULK,
  cases,
  races,
};
writeFileSync(new URL('./prisma-ownership.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
for (const c of cases) {
  const o = c.outcome.ok ? 'ok' : (c.outcome.response?.message ?? JSON.stringify(c.outcome));
  console.log(`${c.name}: ${o} [${c.queries.map((q) => q.paramCount ?? q.params.length).join(',')}]`);
}
for (const r of races) console.log(r.name, JSON.stringify(r.sequential), JSON.stringify(r.concurrent));
