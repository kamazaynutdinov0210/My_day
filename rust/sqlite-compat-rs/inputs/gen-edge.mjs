// Edge inputs for `apps/api/src/common/sqlite-compat.ts`; writes `edge.jsonl` next to this file.
// JS-only values use the bridge markers ($undefined, $num, $utf16, $bigint, $date, $map, ...).
// Run: node rust/sqlite-compat-rs/inputs/gen-edge.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const U = { $undefined: true };
const NaN_ = { $num: 'NaN' };
const NEG0 = { $num: '-0' };
const INF = { $num: 'Infinity' };
const NINF = { $num: '-Infinity' };
const u16 = (s) => ({ $utf16: [...s].flatMap((c) => (c.length === 1 ? [c.charCodeAt(0)] : [...c].map((x) => x.charCodeAt(0)))) });
const lone = (...units) => ({ $utf16: units });
const units = (s) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i));
const cases = [];
const add = (fn, ...args) => cases.push({ fn, args });

// isSqliteDatabaseUrl(url)
for (const url of ['', 'file:', 'file:./dev.db', 'file:C:/data/my day.db?connection_limit=1', 'FILE:x.db',
  ' file:x.db', 'file', 'files:x', 'postgresql://u@localhost/db', 'sqlite:x.db', 'file:\u0000', '\u0000file:',
  'ｆile:', 'file:\ud83d\ude00', U, null, 0, 1, true, {}, [], ['file:'], { $bigint: '1' }, NaN_,
  lone(0x66, 0x69, 0x6c, 0x65, 0x3a, 0xd800), lone(0xd800, 0x66), { $date: '2024-01-01T00:00:00.000Z' }]) {
  add('isSqliteDatabaseUrl', url);
}

// decodeNumberArray(value): native arrays
for (const arr of [[], [1, 2, 3], [1, '2', null, true, {}, [3], 4.5], [NaN_, NEG0, INF, NINF, 0], [U, 1, U],
  [{ $bigint: '7' }, 8], [{ $date: '2024-01-01T00:00:00.000Z' }, 9], [-1e21, 1e-7, 5e-324, 1.7976931348623157e308],
  [[1, 2], [3]], [u16('1'), 2], [{ $num: '1' }, 3]]) {
  add('decodeNumberArray', arr);
}
// decodeNumberArray(value): stored JSON text
const texts = [
  '', ' ', '[]', '[ ]', '[1,2,3]', ' [1, 2.5e3, -0, 0.1] ', '[1e400, -1e400, 1e-400, -1e-400]', '[-0, -0.0, 0e0, -0E-0]',
  '[1E5, 1e+5, 1e-5, 1.5E+2]', '[12345678901234567890, 123456789012345678901234567890e-10]',
  '[1.7976931348623157e308, 1.7976931348623159e308, 4.9e-324, 2.4703282292062327e-324, 2.4703282292062328e-324]',
  '[0.1, 0.2, 0.30000000000000004, 9007199254740993]', '[1,"2",null,true,false,{},[3],{"a":4}]', '{"a":1}', '1', '"[1]"',
  'null', 'true', '[1,]', '[,1]', '[01]', '[1.]', '[.5]', '[+1]', '[-]', '[1e]', '[1e+]', '[0x10]', '[NaN]', '[Infinity]',
  '[-Infinity]', '[\t\n\r 1 \t\n\r]', '[1]\u00a0', '\u00a0[1]', '\ufeff[1]', '[1]\ufeff', '[1]\u2028', '[\u000b1]', '[\f1]',
  '[[1],2,[[3]]]', '[{"a":[1]},3]', '["\\ud800",4]', '["\\uDBFF\\uDFFF",5]', '["\\u12"]', '["\\u12G4",1]',
  '["a\nb",1]', '["a\u001fb",1]', '["a\u007fb",1]', '["\\x41"]', '["\\/\\b\\f\\n\\r\\t\\"\\\\",6]', '["\\\'"]', '[1] x',
  '[1]  ', '[1,2', '[1 2]', '[1,,2]', '{"a":1,"a":2}', '[{"a":1,"a":2},7]', '[{"__proto__":1},8]', '[{"":1},9]',
  '[true,false,null,1]', '[tru]', '[nul]', '[True]', '[1]]', '[[1]', '{"a":[1}', "['1']", '[1]/*c*/', '[1]//c',
  '[-01]', '[-0.5e-3]', '[1e0001]', '[0.000001, 1e-7, 1e21, 1e20]', '[{"a":"b","c":[1,{"d":null}]},10]',
  `[${'1,'.repeat(500)}2]`, `${'['.repeat(3000)}${']'.repeat(3000)}`, `[${'['.repeat(3000)}${']'.repeat(3000)},11]`,
  `[${'{"a":'.repeat(2000)}1${'}'.repeat(2000)},12]`, '[ "x" , 13 , "y" ]', '[{"a" :1 , "b": 2 } , 14]',
];
for (const t of texts) add('decodeNumberArray', t);
for (const v of [
  lone(...units('["'), 0xd800, ...units('",5]')),
  lone(...units('['), 0xd800, ...units(']')),
  lone(...units('[1]'), 0xdc00),
  u16('["\ud83d\ude00",6]'),
  U, null, 0, 5, true, false, {}, { length: 1, 0: 1 }, { $bigint: '1' }, NaN_, { $date: '2024-01-01T00:00:00.000Z' },
  { $map: [[1, 2]] }, { $set: [1, 2] }, { $bytes: [1, 2] }, { $buffer: [1, 2] }, { $regexp: { source: '1', flags: '' } },
]) {
  add('decodeNumberArray', v);
}

// encodeNumberArray(values, sqlite)
for (const arr of [[], [1, 2, 3], [1.5, -2.25, 0.1, 0.30000000000000004], [NEG0, NaN_, INF, NINF, 0],
  [1e21, 1.5e19, 1e-7, 1e-6, 5e-324, 1.7976931348623157e308, 123456789, 9007199254740993, -1e-7]]) {
  for (const sqlite of [true, false]) add('encodeNumberArray', arr, sqlite);
}

// encodeJsonValue(value, sqlite)
const values = [
  null, U, 0, NEG0, NaN_, INF, NINF, 1.5, -7, 1e21, 1e-7, 5e-324, '', 'plain', 'q"b\\s/', 'line\nbreak\ttab\r\b\f',
  '\u0000\u0001\u001f\u007f\u0080\u00a0', '\u2028\u2029', 'caf\u00e9 \ud83d\ude00 \u65e5\u672c', lone(0xd800), lone(0x61, 0xdc00, 0x62),
  lone(0xd83d, 0xde00, 0xd83d), true, false, [], [U, NaN_, null, NEG0, 'x', INF], [[[]]], {}, { a: U, b: 1 },
  { b: 1, a: 2 }, { 1: 'a', 0: 'b', z: 'c' }, { 'k"ey': 1, 'k\nb': 2, 'caf\u00e9': 3, '': 4 }, { __proto__x: 1 },
  { a: { b: { c: [1, { d: null, e: U }] } } }, { $date: '2024-02-29T12:34:56.789Z' }, { $date: 'Invalid' },
  [{ $date: '1970-01-01T00:00:00.000Z' }], { $bigint: '1' }, [1, { $bigint: '2' }], { a: { $bigint: '3' } },
  { $map: [['a', 1]] }, { $set: [1] }, { $regexp: { source: 'a+', flags: 'g' } }, { $bytes: [1, 2, 255] },
  { $buffer: [104, 105] }, { $object: { $num: 1 } }, { $object: { $undefined: true } }, [{ $object: { $date: 'x' } }],
  { nested: [{ $map: [] }, { $set: [] }, { $regexp: { source: '', flags: '' } }] },
  Array.from({ length: 50 }, (_, i) => i * 1.1), { long: 'x'.repeat(2000) },
];
for (const v of values) for (const sqlite of [true, false]) add('encodeJsonValue', v, sqlite);

// containsInsensitive(value, sqlite)
for (const v of ['', 'Task', 'caf\u00e9', '\ud83d\ude00', 'a%b_c', ' x ', lone(0xd800), lone(0x61, 0xdfff)]) {
  for (const sqlite of [true, false]) add('containsInsensitive', v, sqlite);
}

const file = fileURLToPath(new URL('./edge.jsonl', import.meta.url));
writeFileSync(file, `${cases.map((c) => JSON.stringify(c)).join('\n')}\n`);
console.log(`wrote ${cases.length} cases to ${file}`);
