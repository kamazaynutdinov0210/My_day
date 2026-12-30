// Writes inputs/edge.jsonl: scenarios for `storageOnce` (see apps/desktop/src/storage.bridge.ts).
// Run: node inputs/gen-edge.mjs
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const out = [];
const add = (scenario) => out.push({ fn: 'storageOnce', args: [typeof scenario === 'string' ? scenario : JSON.stringify(scenario)] });

const b64 = (buf) => Buffer.from(buf).toString('base64');
const sqlite = (label = 'live', size = 116) => {
  const buf = Buffer.alloc(size, label.charCodeAt(0));
  Buffer.from('SQLite format 3\0').copy(buf, 0);
  Buffer.from(label).copy(buf, 16);
  return buf;
};
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const NOW = 1_700_000_000_123; // 2023-11-14T22:13:20.123Z
const STAMP = '2023-11-14T22-13-20-123Z';
const file = (path, data) => (typeof data === 'string' ? { path, text: data } : { path, base64: b64(data) });
const dir = (path, mtime) => (mtime === undefined ? { path, dir: true } : { path, dir: true, mtime });
const link = (path, to) => ({ path, link: to });
const call = (fn, args = {}) => ({ fn, ...args });
const s = (tree, c, extra = {}) => add({ now: NOW, tree, call: c, ...extra });

const LIVE_DB = sqlite('live');
const BK_DB = sqlite('backup', 140);
const live = (extra = []) => [file('database/myday.db', LIVE_DB), ...extra];
const backup = (name, { db = BK_DB, manifest, meta, ai, attachments = [], extra = [] } = {}) => {
  const root = `backups/manual/${name}`;
  const t = [];
  if (db !== null) t.push(file(`${root}/database/myday.db`, db));
  if (manifest !== undefined) t.push(file(`${root}/manifest.json`, typeof manifest === 'string' ? manifest : JSON.stringify(manifest)));
  if (meta !== undefined) t.push(file(`${root}/database/database-metadata.json`, meta));
  if (ai !== undefined) t.push(file(`${root}/settings/ai-config.json`, ai));
  for (const [p, d] of attachments) t.push(d === null ? dir(`${root}/attachments/${p}`) : file(`${root}/attachments/${p}`, d));
  return [...t, ...extra.map((e) => ({ ...e, path: `${root}/${e.path}` }))];
};
const deep = (n, open = '[', close = ']', leaf = '0') => open.repeat(n) + leaf + close.repeat(n);
const deepObj = (n) => '{"a":'.repeat(n) + '1' + '}'.repeat(n);

// ---------- invalid scenarios ----------
for (const text of ['', 'x', '[]', 'null', '5', '"s"', '{}', '{"now":0,"tree":[]}', '{"now":0,"call":{"fn":"listBackups"}}']) add(text);
const ok = { now: 0, tree: [], call: { fn: 'listBackups' } };
for (const bad of [
  { ...ok, extra: 1 },
  { ...ok, now: 1.5 },
  { ...ok, now: '0' },
  { ...ok, now: 8.64e15 + 1 },
  { ...ok, now: -8.64e15 - 1 },
  { ...ok, disk: { bavail: 1, bsize: 1 } },
  { ...ok, disk: { bavail: -1, bsize: 1, blocks: 1 } },
  { ...ok, disk: { bavail: 2 ** 53, bsize: 1, blocks: 1 } },
  { ...ok, disk: { bavail: 1, bsize: 1, blocks: 1, x: 1 } },
  { ...ok, disk: [] },
  { ...ok, tree: {} },
  { ...ok, tree: [null] },
  { ...ok, tree: [{ path: 'a' }] },
  { ...ok, tree: [{ path: 'a', text: 1 }] },
  { ...ok, tree: [{ path: 'a', text: 'x', base64: '' }] },
  { ...ok, tree: [{ path: 'a', dir: false }] },
  { ...ok, tree: [{ path: 'a', dir: true, mtime: -1 }] },
  { ...ok, tree: [{ path: 'a', dir: true, mtime: 4294967296000 }] },
  { ...ok, tree: [{ path: 'a', dir: true, mtime: 1.5 }] },
  { ...ok, tree: [{ path: '', text: 'x' }] },
  { ...ok, tree: [{ path: 'a/', text: 'x' }] },
  { ...ok, tree: [{ path: '/a', text: 'x' }] },
  { ...ok, tree: [{ path: 'a//b', text: 'x' }] },
  { ...ok, tree: [{ path: '.a', text: 'x' }] },
  { ...ok, tree: [{ path: 'a.', text: 'x' }] },
  { ...ok, tree: [{ path: '..', text: 'x' }] },
  { ...ok, tree: [{ path: 'a\\b', text: 'x' }] },
  { ...ok, tree: [{ path: 'a b', text: 'x' }] },
  { ...ok, tree: [{ path: 'é', text: 'x' }] },
  { ...ok, tree: [{ path: 'a'.repeat(49), text: 'x' }] },
  { ...ok, tree: [{ path: ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(19)].join('/'), text: 'x' }] },
  { ...ok, tree: [{ path: ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(18)].join('/'), text: 'x' }] },
  { ...ok, tree: [{ path: 'a/b/c/d/e/f/g', text: 'x' }] },
  { ...ok, tree: [{ path: 'CON', text: 'x' }] },
  { ...ok, tree: [{ path: 'nul.txt', text: 'x' }] },
  { ...ok, tree: [{ path: 'com1', text: 'x' }] },
  { ...ok, tree: [{ path: 'LPT9.log', text: 'x' }] },
  { ...ok, tree: [{ path: 'a', text: 'x' }, { path: 'A', text: 'y' }] },
  { ...ok, tree: [{ path: 'a', text: 'x' }, { path: 'a/b', text: 'y' }] },
  { ...ok, tree: [{ path: 'a', dir: true }, { path: 'a', dir: true }] },
  { ...ok, tree: [{ path: 'x', link: 'y' }] },
  { ...ok, tree: [{ path: 'backups/manual', link: 'y' }] },
  { ...ok, tree: [{ path: 'backups/other/b', link: 'y' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/database', link: 'y' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/Settings/x', link: 'y' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'f' }, { path: 'f', text: '' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'f/x' }, { path: 'f', text: '' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'backups/manual/b/l/x' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'backups/manual/b/l' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'backups/manual/b/m' }, { path: 'backups/manual/b/m', link: 'x' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 'x' }, { path: 'backups/manual/b/l/y', text: '' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: '' }] },
  { ...ok, tree: [{ path: 'backups/manual/b/l', link: 5 }] },
  { ...ok, call: null },
  { ...ok, call: { fn: 'nope' } },
  { ...ok, call: { fn: 'listBackups', x: 1 } },
  { ...ok, call: { fn: 'dirSize' } },
  { ...ok, call: { fn: 'dirSize', dir: 5 } },
  { ...ok, call: { fn: 'dirSize', dir: '../x' } },
  { ...ok, call: { fn: 'updateDatabaseMetadata', patch: [], appVersion: 'v' } },
  { ...ok, call: { fn: 'updateDatabaseMetadata', patch: {}, appVersion: 1 } },
  { ...ok, call: { fn: 'updateDatabaseMetadata', patch: {} } },
  { ...ok, call: { fn: 'getStorageInfo' } },
  { ...ok, call: { fn: 'createBackup', kind: 'other', reason: 'r', appVersion: 'v' } },
  { ...ok, call: { fn: 'createBackup', kind: 'manual', reason: 1, appVersion: 'v' } },
  { ...ok, call: { fn: 'createBackup', kind: 'manual', reason: 'r', appVersion: 'v', other: 1 } },
  { ...ok, call: { fn: 'resolveBackupPath', id: 1 } },
  { ...ok, call: { fn: 'verifyBackupDatabaseAgainstManifest', dir: '' } },
  { ...ok, call: { fn: 'pruneAutomaticBackups', retentionCount: '1' } },
  { ...ok, call: { fn: 'readBackupManifest', dir: 'a/../b' } },
  { ...ok, call: { fn: 'toString' } },
  { ...ok, call: { fn: 'constructor' } },
]) add(bad);

// ---------- readDatabaseMetadata ----------
const META = 'database/database-metadata.json';
const metaTexts = [
  '{"appVersion":"1.0","schemaVersion":"s","lastBackupAt":null}',
  '{}',
  'not json',
  '',
  '\ufeff{"a":1}',
  '[1,2]',
  '"str"',
  'null',
  '5',
  'true',
  '{"__proto__":{"x":1},"b":2}',
  '{"10":"ten","2":"two","b":"b","1":"one","a":"a","4294967295":"big","-1":"neg","01":"lead"}',
  '{"a":1,"a":2,"b":3}',
  '{"n":[1e21,1e-7,-0,0.1,123456789012345680000,5e-324,1.7976931348623157e308,1e400,-1e400]}',
  '{"s":"\\ud800\\udc00 \\ud800 \\udfff é \\u0000 \\u001f \\u2028"}',
  ' \t\n{"x":1}\r\n ',
  '{"x":1} x',
  deepObj(100),
  deep(100),
];
for (const t of metaTexts) s(live([file(META, t)]), call('readDatabaseMetadata'));
s([], call('readDatabaseMetadata'));
s([dir(META)], call('readDatabaseMetadata'));
s([file(META, Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xc3, 0x28, 0xe2, 0x82, 0x22, 0x7d]))], call('readDatabaseMetadata'));

// ---------- updateDatabaseMetadata ----------
const patches = [
  {},
  { lastIntegrityCheckAt: '2024-01-01T00:00:00.000Z' },
  { appVersion: 'patched', schemaVersion: 'p', '3': 'three', '1': 'one' },
  { nested: { a: [1, { b: null }] }, num: 1e21, neg: -0 },
  { __proto__: null, x: 1 },
];
for (const t of metaTexts.slice(0, 17)) {
  s(live([file(META, t)]), call('updateDatabaseMetadata', { patch: { lastBackupAt: 'b' }, appVersion: '2.0' }));
}
for (const p of patches) s([file(META, '{"schemaVersion":"old","keep":1}')], call('updateDatabaseMetadata', { patch: p, appVersion: 'é😀' }));
add(`{"now":0,"tree":[{"path":"${META}","text":"{}"}],"call":{"fn":"updateDatabaseMetadata","patch":{"__proto__":{"a":1},"k":"\\ud800"},"appVersion":"\\udc00x"}}`);
s([file(META, '{"a":1}')], call('updateDatabaseMetadata', { patch: { lastBackupAt: null }, appVersion: '' }));
s([], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([dir('database')], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([dir(META)], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([file('database', 'x')], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([file(META, deepObj(1000))], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([file(META, `{"d":${deep(1000)}}`)], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([file(META, deep(10000))], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([file(META, deepObj(10000))], call('updateDatabaseMetadata', { patch: {}, appVersion: 'v' }));
s([dir('database')], call('updateDatabaseMetadata', { patch: JSON.parse(`{"d":${deepObj(10000)}}`), appVersion: 'v' }));

// ---------- dirSize ----------
const sized = [file('d/a', 'x'.repeat(10)), file('d/sub/b', 'yy'), dir('d/empty'), file('d/sub/deep/c', Buffer.alloc(1000))];
for (const d of ['', 'd', 'd/sub', 'missing', 'd/a', 'd/a/x', 'D/SUB']) s(sized, call('dirSize', { dir: d }));
s([...sized, link('backups/manual/b/l', 'd'), file('backups/manual/b/f', 'abc')], call('dirSize', { dir: 'backups' }));
s([link('backups/manual/b/l', 'nowhere')], call('dirSize', { dir: 'backups' }));
s([link('backups/manual/b', 'd'), ...sized], call('dirSize', { dir: 'backups/manual/b' }));
s([link('backups/manual/b', 'nowhere')], call('dirSize', { dir: 'backups/manual/b' }));

// ---------- verifySqliteFile ----------
const headers = [
  LIVE_DB,
  sqlite('x', 100),
  sqlite('x', 99),
  Buffer.concat([Buffer.from('SQLite format 3'), Buffer.alloc(90, 0xff)]),
  Buffer.concat([Buffer.from('SQLite format 2\0'), Buffer.alloc(90)]),
  Buffer.concat([Buffer.from('sqlite format 3\0'), Buffer.alloc(90)]),
  Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('SQLite format 3\0'), Buffer.alloc(90)]),
  Buffer.alloc(0),
];
for (const h of headers) s([file('f', h)], call('verifySqliteFile', { file: 'f' }));
for (const f of ['missing', 'd', '', 'f/x']) s([file('f', LIVE_DB), dir('d')], call('verifySqliteFile', { file: f }));
s([link('backups/manual/b/l', 'd'), file('d/x', LIVE_DB)], call('verifySqliteFile', { file: 'backups/manual/b/l/x' }));
s([link('backups/manual/b/l', 'd'), file('d/x', LIVE_DB)], call('verifySqliteFile', { file: 'backups/manual/b/l' }));

// ---------- getStorageInfo ----------
const full = live([
  file(META, '{"schemaVersion":"20240101","lastBackupAt":"2024-01-02","lastIntegrityCheckAt":"2024-01-03"}'),
  file('attachments/a', 'aaaa'),
  file('attachments/x/b', 'bb'),
  file('backups/manual/m/database/myday.db', BK_DB),
  file('analytics/e.jsonl', 'eee'),
  file('exports/x.csv', 'x'),
  file('cache/c', 'c'),
  file('logs/l.log', 'not counted'),
]);
const disks = [undefined, { bavail: 0, bsize: 0, blocks: 0 }, { bavail: 1234567, bsize: 4096, blocks: 9999999 }, { bavail: 2 ** 53 - 1, bsize: 2 ** 53 - 1, blocks: 3 }];
for (const disk of disks) s(full, call('getStorageInfo', { appVersion: '1.2.3' }), disk ? { disk } : {});
for (const t of ['{"lastBackupAt":5,"lastIntegrityCheckAt":null,"schemaVersion":7}', 'null', '[]', '"x"', 'bad', '{"schemaVersion":""}']) {
  s([file(META, t)], call('getStorageInfo', { appVersion: '' }));
}
s([dir('database/myday.db')], call('getStorageInfo', { appVersion: 'v' }));
s([file('attachments', 'x')], call('getStorageInfo', { appVersion: 'v' }));
s([file('cache', 'x')], call('getStorageInfo', { appVersion: 'v' }));
s([link('backups/manual/b/l', 'nowhere')], call('getStorageInfo', { appVersion: 'v' }));

// ---------- createBackup ----------
const cb = (o = {}) => call('createBackup', { kind: 'manual', reason: 'manual', appVersion: '1.0', ...o });
const rich = live([
  file('database/myday.db-wal', 'wal'),
  file('database/myday.db-shm', 'shm'),
  file(META, '{"schemaVersion":"20240101","x":1}'),
  file('settings/ai-config.json', '{"provider":"x"}'),
  file('settings/secure-config.json', 'secret'),
  file('attachments/a/b.txt', 'B'),
  dir('attachments/empty'),
  file('analytics/e.jsonl', 'e'),
  file('logs/l', 'l'),
]);
s(rich, cb());
s(rich, cb({ kind: 'automatic', reason: 'daily', hasApiKey: true }));
for (const h of [false, 0, 1, '', 'x', null, [], {}, 'false']) s(live(), cb({ hasApiKey: h }));
s(live(), cb({ reason: 'é😀\u0000"\\', appVersion: '' }));
add(`{"now":0,"tree":[{"path":"database/myday.db","text":"x"}],"call":{"fn":"createBackup","kind":"manual","reason":"\\ud800","appVersion":"\\udfffv"}}`);
s([], cb());
s([dir('database')], cb());
s([dir('database/myday.db')], cb());
s(live([dir('database/myday.db-wal')]), cb());
s(live([dir('database/myday.db-shm')]), cb());
s(live([dir(META)]), cb());
s(live([dir('settings/ai-config.json')]), cb());
s(live([file('attachments', 'a file')]), cb());
s(live([file('analytics', 'a file')]), cb({ kind: 'automatic' }));
s(live([file('backups/manual', 'x')]), cb());
s(live([file('backups', 'x')]), cb());
s(live([file('backups/automatic', 'x')]), cb());
s(live([file('backups', 'x')]), cb({ kind: 'automatic' }));
s(live([dir(`backups/manual/myday-manual-${STAMP}`)]), cb());
s(live([file(`backups/manual/myday-manual-${STAMP}`, 'x'), dir(`backups/manual/myday-manual-${STAMP}-0101`), file(`backups/manual/myday-manual-${STAMP}-0202`, '')]), cb());
s(live([dir(`backups/automatic/myday-automatic-${STAMP}`)]), cb({ kind: 'automatic' }));
for (const t of ['null', '[1]', '"s"', 'bad', '{"schemaVersion":5}', '{"lastBackupAt":"old","schemaVersion":"x"}']) s(live([file(META, t)]), cb());
for (const now of [0, -1, 8.64e15, -8.64e15, 253402300800000, -62198755200000, 1e12 + 0.0, 951782400000]) add({ now, tree: live(), call: cb() });
s(live([file(META, deep(10000))]), cb());

// ---------- resolveBackupPath ----------
const ids = [
  'manual/myday-manual-1', '', '.', '..', '../x', 'manual/../..', 'manual/../../backups', 'manual/../../backupsX', 'manual\\x', 'manual/x/',
  'C:\\x', 'c:manual', 'C:manual', 'D:x', 'd:', '\\\\srv\\share\\x', '//srv/share', '/x', '\\x', ' ', 'manual/./x', 'a:b', 'manual/CON',
  'manual/x\u0000y', 'manual/\ud800', '\\\\?\\C:\\x', 'manual/.../x', '....',
];
for (const id of ids) s([], call('resolveBackupPath', { id }));
add('{"now":0,"tree":[],"call":{"fn":"resolveBackupPath","id":"\\udc00/x"}}');

// ---------- listBackups ----------
const auto = (name, files = [], mtime) => [dir(`backups/automatic/${name}`, mtime), ...files.map((f) => ({ ...f, path: `backups/automatic/${name}/${f.path}` }))];
const man = (name, files = [], mtime) => [dir(`backups/manual/${name}`, mtime), ...files.map((f) => ({ ...f, path: `backups/manual/${name}/${f.path}` }))];
const mf = (o) => file('manifest.json', typeof o === 'string' ? o : JSON.stringify(o));
s([], call('listBackups'));
s([dir('backups/manual'), dir('backups/automatic')], call('listBackups'));
s(
  [
    ...man('m1', [mf({ createdAt: '2024-01-02T00:00:00.000Z', appVersion: '1', schemaVersion: 's', reason: 'r' }), file('database/myday.db', BK_DB)]),
    ...man('m2', [], 1_600_000_000_000),
    ...auto('a1', [mf({ createdAt: '2024-01-03T00:00:00.000Z', appVersion: { o: 1 }, schemaVersion: null, reason: [1] })]),
    ...auto('a2', [mf('not json')]),
    file('backups/manual/stray.txt', 'x'),
    link('backups/manual/linked', 'backups/automatic/a1'),
  ],
  call('listBackups'),
);
for (const t of ['null', '0', '""', 'false', '"str"', '[]', '{"createdAt":5}', '{"createdAt":""}', '{"createdAt":null,"reason":null}']) s(man('m', [mf(t)]), call('listBackups'));
s(man('m', [dir('manifest.json')]), call('listBackups'));
s(man('m', [file('database/myday.db', ''), mf({ createdAt: 'b' })]), call('listBackups'));
s(man('m', [dir('database/myday.db')]), call('listBackups'));
s([file('backups/manual', 'x')], call('listBackups'));
s([file('backups/automatic', 'x')], call('listBackups'));
s(man('m', [link('attachments/l', 'nowhere')]), call('listBackups'));
s(man('m', [link('l', 'cache'), file('x', 'abc')]).concat([file('cache/big', Buffer.alloc(5000))]), call('listBackups'));
// Ordering: localeCompare (ICU root collation), descending, stable for ties.
const order = [
  '2024-01-01T00:00:00.000Z', '2024-01-01T00:00:00.001Z', '2023-12-31T23:59:59.999Z', '2024-01-01 00:00', '2024-01-01t00:00:00.000z',
  'a', 'A', 'b', 'B', '_', '-', '.', ' x', 'x', '1', '10', '9', 'é', 'e', 'E', 'z', 'Ω', 'я', 'Я', '中', '😀', '\u0000', '', 'ab', 'a-b', 'a_b', 'a b', 'ä', 'ae', 'ß', 'ss',
  '+275760-09-13T00:00:00.000Z', '-000001-01-01T00:00:00.000Z',
];
for (let i = 0; i < order.length; i += 6) {
  const chunk = order.slice(i, i + 6);
  s(chunk.flatMap((c, j) => (j % 2 ? auto(`b${j}`, [mf({ createdAt: c })]) : man(`b${j}`, [mf({ createdAt: c })]))), call('listBackups'));
}
s([...man('x1', [mf({ createdAt: 'same' })]), ...man('x0', [mf({ createdAt: 'same' })]), ...auto('y', [mf({ createdAt: 'same' })]), ...man('X2', [mf({ createdAt: 'SAME' })])], call('listBackups'));
s([...man('t1', [], 1_700_000_000_000), ...man('t2', [], 1_700_000_000_001), ...auto('t3', [], 0), ...auto('t4', [], 4294967295999)], call('listBackups'));
add('{"now":0,"tree":[{"path":"backups/manual/m/manifest.json","text":"{\\"createdAt\\":\\"\\\\ud800\\",\\"reason\\":\\"\\\\udc00\\"}"},{"path":"backups/manual/n/manifest.json","text":"{\\"createdAt\\":\\"\\\\ud7ff\\"}"}],"call":{"fn":"listBackups"}}');

// ---------- readBackupManifest ----------
for (const t of ['{"format":"myday-backup","x":[1,2]}', 'null', 'bad', '', '"s"', '\ufeff{}']) s([file('b/manifest.json', t)], call('readBackupManifest', { dir: 'b' }));
s([], call('readBackupManifest', { dir: 'b' }));
s([dir('b/manifest.json')], call('readBackupManifest', { dir: 'b' }));
s([file('manifest.json', '{"a":1}')], call('readBackupManifest', { dir: '' }));
s([file('b', 'x')], call('readBackupManifest', { dir: 'b' }));

// ---------- verifyBackupDatabaseAgainstManifest ----------
const V = (manifest, db = BK_DB, dbPath = 'b/database/myday.db') => [
  ...(manifest === undefined ? [] : [file('b/manifest.json', typeof manifest === 'string' ? manifest : JSON.stringify(manifest))]),
  ...(db === null ? [] : [file(dbPath, db)]),
];
const vcall = (db = 'b/database/myday.db') => call('verifyBackupDatabaseAgainstManifest', { dir: 'b', db });
const H = sha(BK_DB);
for (const m of [
  undefined,
  {},
  { databaseSizeBytes: BK_DB.length, databaseSha256: H },
  { databaseSizeBytes: BK_DB.length + 1, databaseSha256: H },
  { databaseSizeBytes: BK_DB.length, databaseSha256: H.replace(/./, '0') },
  { databaseSha256: H.toUpperCase() },
  { databaseSha256: ` \t\n${H}\u00a0\ufeff\u3000` },
  { databaseSha256: `\u0085${H}` },
  { databaseSha256: `${H}\u180e` },
  { databaseSha256: '   ' },
  { databaseSha256: '' },
  { databaseSha256: 5 },
  { databaseSizeBytes: String(BK_DB.length) },
  { databaseSizeBytes: BK_DB.length + 0.5 },
  { databaseSizeBytes: null, databaseSha256: null },
  { databaseSha256: H.replace(/a/g, '\u212a') },
  { databaseSha256: H.replace(/e/g, 'E') },
  'null',
  '"str"',
  '[]',
  'bad',
  `{"databaseSizeBytes":1e400}`,
  `{"databaseSizeBytes":-0}`,
]) s(V(m), vcall());
s(V({ databaseSizeBytes: 0 }, Buffer.alloc(0)), vcall());
s(V({ databaseSizeBytes: 5 }, null), vcall());
s(V({ databaseSha256: H }, null), vcall());
s([file('b/manifest.json', '{"databaseSizeBytes":0,"databaseSha256":"x"}'), dir('b/database/myday.db')], vcall());
s([file('b/manifest.json', '{"databaseSha256":"x"}'), dir('b/database/myday.db')], vcall());
s(V({ databaseSizeBytes: 1 }), vcall('b/database/myday.db/x'));

// ---------- assertNoLinkEntries ----------
const tree1 = [file('backups/manual/b/attachments/a/1', '1'), file('backups/manual/b/attachments/z', 'z'), dir('backups/manual/b/attachments/m/n')];
s(tree1, call('assertNoLinkEntries', { dir: 'backups/manual/b/attachments' }));
s(tree1, call('assertNoLinkEntries', { dir: 'missing' }));
s(tree1, call('assertNoLinkEntries', { dir: 'backups/manual/b/attachments/z' }));
s([...tree1, link('backups/manual/b/attachments/a/l1', 'cache'), link('backups/manual/b/attachments/m/l2', 'nowhere'), link('backups/manual/b/attachments/l0', 'cache')], call('assertNoLinkEntries', { dir: 'backups' }));
s([...tree1, link('backups/manual/b/attachments/a/l1', 'cache'), link('backups/manual/b/attachments/m/l2', 'nowhere')], call('assertNoLinkEntries', { dir: 'backups/manual/b/attachments/m' }));
s([link('backups/manual/b', 'cache'), file('cache/x', '')], call('assertNoLinkEntries', { dir: 'backups/manual/b' }));
s([link('backups/manual/b', 'nowhere')], call('assertNoLinkEntries', { dir: 'backups/manual/b' }));
s([link('backups/manual/b/A', 'x'), link('backups/manual/b/b', 'x'), link('backups/manual/b/_', 'x'), link('backups/manual/b/0', 'x')], call('assertNoLinkEntries', { dir: '' }));

// ---------- restoreFromBackupDir ----------
const R = (tree, dirName = 'backups/manual/b') => s(tree, call('restoreFromBackupDir', { dir: dirName }));
const liveRich = live([
  file('database/myday.db-wal', 'old wal'),
  file('database/myday.db-shm', 'old shm'),
  file(META, '{"schemaVersion":"live","lastBackupAt":"x"}'),
  file('attachments/old.txt', 'old'),
  file('settings/ai-config.json', '{"old":true}'),
  file('settings/secure-config.json', 'keep'),
]);
R([...liveRich, ...backup('b', { manifest: { databaseSizeBytes: BK_DB.length, databaseSha256: H }, meta: '{"schemaVersion":"evil","a":1}', ai: '{"new":1}', attachments: [['n.txt', 'new'], ['d/e.txt', 'e'], ['empty', null]], extra: [file('database/myday.db-wal', 'bk wal')] })]);
R([...liveRich, ...backup('b')]);
R([...live(), ...backup('b', { db: null })]);
R([...live(), ...backup('b', { db: sqlite('x', 99) })]);
R([...live(), ...backup('b', { db: Buffer.alloc(200) })]);
R([...live(), ...backup('b', { db: null, extra: [dir('database/myday.db')] })]);
R([...live(), ...backup('b', { manifest: { databaseSizeBytes: 1 } })]);
R([...live(), ...backup('b', { manifest: { databaseSha256: 'ab' } })]);
R([...live(), ...backup('b', { manifest: 'corrupt' })]);
R([...live(), ...backup('b', { attachments: [['ok', 'x']], extra: [link('attachments/sub/l', 'cache')] })]);
R([...live(), ...backup('b', { extra: [link('attachments', 'cache')] })]);
R([...live(), ...backup('b', { extra: [link('analytics', 'cache'), link('other', 'nowhere')] })]);
R([...live([file('database/restore-01010101.tmp', 'stale')]), ...backup('b')]);
R([...live([dir('database/restore-01010101.tmp')]), ...backup('b')]);
R([...live([dir('database/restore-01010101.tmp-wal')]), ...backup('b', { extra: [file('database/myday.db-wal', 'w')] })]);
R([...live([file('database/restore-01010101.tmp-shm', 'stale')]), ...backup('b')]);
R(backup('b'));
R([file('database', 'not a dir'), ...backup('b')]);
R([...live([dir('database/myday.db-wal')]), ...backup('b')]);
R([...live([dir('database/myday.db-shm')]), ...backup('b')]);
R([dir('database/myday.db'), ...backup('b')]);
R([dir('database/myday.db/inner'), ...backup('b')]);
R([...live(), ...backup('b', { extra: [dir('database/myday.db-wal'), file('database/myday.db-shm', 's')] })]);
for (const t of ['{"schemaVersion":"x","keep":[1]}', '[1]', 'null', 'bad', '"s"', '{}', '{"__proto__":1,"schemaVersion":2,"3":3}', deep(10000), deepObj(10000), `{"d":${deep(1000)}}`]) {
  R([...live(), ...backup('b', { meta: t })]);
}
R([...live([file(META, '{"schemaVersion":"live","b":2}')]), ...backup('b')]);
R([...live([file(META, 'garbage')]), ...backup('b')]);
R([...live([dir(META)]), ...backup('b')]);
R([...live([dir(META)]), ...backup('b', { meta: '{}' })]);
R([...live(), ...backup('b', { extra: [dir('database/database-metadata.json')] })]);
R([...live([file('attachments', 'file')]), ...backup('b', { attachments: [['a', 'x']] })]);
R([...live([file('attachments/keep', 'x')]), ...backup('b')]);
R([...live(), ...backup('b', { extra: [file('attachments', 'a file')] })]);
R([...live([dir('attachments/a/b')]), ...backup('b', { attachments: [['a/b', 'file now']] })]);
R([...live(), ...backup('b', { ai: '{"x":1}' })]);
R([...live([file('settings', 'x')]), ...backup('b', { ai: '{"x":1}' })]);
R([...live([dir('settings/ai-config.json')]), ...backup('b', { ai: '{"x":1}' })]);
R([...live(), ...backup('b', { extra: [dir('settings/ai-config.json')] })]);
R([...live(), ...backup('b', { manifest: { databaseSizeBytes: BK_DB.length, databaseSha256: H.toUpperCase() } })]);
R([...live(), link('backups/manual/lnk', 'cache'), file('cache/database/myday.db', BK_DB), file('cache/attachments/x', 'x')], 'backups/manual/lnk');
R([...live(), ...backup('b')], 'backups/manual/missing');
R([...live(), ...backup('b')], '');
R([...live(), file('database/x/myday.db', BK_DB)], 'database/x/..');

// ---------- pruneAutomaticBackups ----------
const autos = [
  ...auto('a1', [mf({ createdAt: '2024-01-01T00:00:00.000Z' })]),
  ...auto('a2', [mf({ createdAt: '2024-01-03T00:00:00.000Z' })]),
  ...auto('a3', [mf({ createdAt: '2024-01-02T00:00:00.000Z' }), file('x/y', 'z')]),
  ...man('m1', [mf({ createdAt: '2020-01-01T00:00:00.000Z' })]),
  file('backups/automatic/stray', 'x'),
];
for (const n of [0, -1, 0.5, 1, 1.5, 2, 2.9, 3, 4, 1e300, 1e400, -1e400]) {
  s(autos, n === 1e400 || n === -1e400 ? call('pruneAutomaticBackups', { retentionCount: 0 }) : call('pruneAutomaticBackups', { retentionCount: n }));
}
add(`{"now":0,"tree":[{"path":"backups/automatic/a/manifest.json","text":"{}"}],"call":{"fn":"pruneAutomaticBackups","retentionCount":1e400}}`);
add(`{"now":0,"tree":[{"path":"backups/automatic/a/manifest.json","text":"{}"},{"path":"backups/automatic/b/manifest.json","text":"{}"}],"call":{"fn":"pruneAutomaticBackups","retentionCount":-1e400}}`);
s([...auto('a1', [mf('null')]), ...auto('a2')], call('pruneAutomaticBackups', { retentionCount: 1 }));
s([...auto('a1', [link('attachments/l', 'nowhere')])], call('pruneAutomaticBackups', { retentionCount: 1 }));
s([...auto('a1', [link('l', 'cache')]), ...auto('a2', [mf({ createdAt: 'z' }), link('m', 'cache')]), file('cache/keep', 'k')], call('pruneAutomaticBackups', { retentionCount: 1 }));
s([link('backups/automatic/a0', 'cache'), ...auto('a1'), file('cache/keep', 'k')], call('pruneAutomaticBackups', { retentionCount: 1 }));
s([file('backups/automatic', 'x')], call('pruneAutomaticBackups', { retentionCount: 1 }));

writeFileSync(new URL('./edge.jsonl', import.meta.url), out.map((o) => JSON.stringify(o)).join('\n') + '\n');
console.log(`${out.length} inputs`);
