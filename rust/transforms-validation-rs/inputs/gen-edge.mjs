// Writes inputs/edge.jsonl: real and hostile inputs for `rust-anything record --inputs`.
// Run: node inputs/gen-edge.mjs (from rust/transforms-validation-rs). Markers as in `rust-anything explain values`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = [];
const add = (fn, args) => lines.push(JSON.stringify({ fn, args }));

// toArray: what the query parser gives for ?status=..., repeated keys, a[b]=1, nothing.
const values = [
  { $undefined: true }, null, '', ' ', 'a', '0', 'false', 'TODO', ['TODO'], ['TODO', 'DONE'], [], [''], [null], ['', ''],
  { a: '1' }, { 1: 'x', b: 'y', 0: 'z' }, { b: { 2: 1, a: 0, 1: 1 } }, [{ 10: 'a', 9: 'b', x: 'c' }], { '01': 1, 1: 2 },
  { 4294967294: 1, 4294967295: 2, a: 3, 0: 4 }, { '-1': 1, 1.5: 2, 2: 3 }, 0, -0, 1, false, true, { $num: 'NaN' },
  { $num: '-0' }, { $num: 'Infinity' }, { $bigint: '1' }, { $utf16: [0xd800] }, { $utf16: [0x61, 0xdc00] },
  { $date: '2024-02-29T12:00:00.000Z' }, { $object: { $x: 1 } }, [[['a']]], 'a,b', '\u0000', '\ud83d\ude00',
  ['a', { $undefined: true }], { __proto__: null, a: 1 },
];
for (const v of values) add('toArray', [v]);
// Raw lines: JSON.stringify above already gives V8 key order, so these keep integer-like keys out of order.
for (const raw of ['{"b":"y","1":"x","0":"z"}', '[{"x":"c","10":"a","9":"b"}]', '{"a":{"z":1,"2":1,"1":1}}',
  '{"a":3,"4294967295":2,"4294967294":1,"0":4}', '{"01":1,"1":2,"-1":3,"1.5":4}', '{"$object":{"b":1,"0":2}}',
  '{"$map":[[{"b":1,"0":2},{"y":1,"3":2}]]}']) lines.push(`{"fn":"toArray","args":[${raw}]}`);

// flattenValidationErrors / validationExceptionFactory on ValidationError trees (values, markers as recorded).
const u = (...units) => ({ $utf16: units });
const trees = [
  [], [{ property: 'title' }], [{ property: 'title', constraints: {} }], [{ property: 'title', constraints: null }],
  [{ property: 'title', constraints: { isString: 'title must be a string', isLength: 'title must be longer than or equal to 1 characters' } }],
  [{ property: 'title', constraints: { b: '2', a: '1', 1: 'one', 0: 'zero', 10: 'ten', 9: 'nine' } }],
  [{ property: 'x', constraints: { '01': 'a', 1: 'b', '-1': 'c', 1.5: 'd', 4294967294: 'e', 4294967295: 'f' } }],
  [{ property: 'a', constraints: { k: 'v', k2: 'v' } }, { property: 'b', constraints: { k: 'w' } }],
  [{ property: 'items', children: [{ property: '0', constraints: { isCuid: 'each value in items must be a CUID' } }, { property: '1', children: [{ property: 'name', constraints: { isString: 'm' } }] }] }],
  [{ property: 'a', constraints: { x: 'own' }, children: [{ property: 'b', constraints: { y: 'child' }, children: [{ property: 'c', constraints: { z: 'grandchild' } }] }] }, { property: 'd', constraints: { w: 'sibling' } }],
  [{ property: '', constraints: { x: 'empty property' } }], [{ property: '', children: [{ property: '', constraints: { x: 'm' } }] }],
  [{ property: 'p', children: null }], [{ property: 'p', children: [] }], [{ property: 'p', constraints: null, children: null }],
  [{ property: 'ünï', constraints: { x: '\u2028 \u0000 é 😀' } }], [{ property: 'a.b', constraints: { x: 'dots' } }],
  [{ property: 'p', constraints: { x: '' } }], [{ property: '__proto__', constraints: { x: 'm' } }],
  [{ property: 'p', constraints: { constructor: 'c', toString: 't', hasOwnProperty: 'h' } }],
  [{ property: u(0xd800), constraints: { x: u(0xdc00, 0x6d) } }], [{ property: 'p', children: [{ property: u(0x61, 0xd83d), constraints: { y: 'm' } }] }],
  // Markers where an object is expected: Date, Map and Set have no own enumerable values; typed arrays list their numbers.
  [{ property: 'p', constraints: { $date: '2024-02-29T12:00:00.000Z' } }], [{ property: 'p', constraints: { $date: 'Invalid' } }],
  [{ property: 'p', constraints: { $map: [['a', 'b']] } }], [{ property: 'p', constraints: { $set: ['a'] } }],
  [{ property: 'p', constraints: { $map: [] } }], [{ property: 'p', constraints: { $bytes: [] } }], [{ property: 'p', constraints: { $bytes: [1] } }],
  [{ property: 'p', constraints: { $buffer: [] } }], [{ property: 'p', constraints: { $buffer: [65] } }],
  [{ property: 'p', constraints: { $typed: { kind: 'Float64Array', values: [] } } }], [{ property: 'p', constraints: { $typed: { kind: 'Int8Array', values: [1] } } }],
  [{ property: 'p', constraints: { $object: { $x: 'dollar key' } } }], [{ property: 'p', constraints: { $object: { $num: 'm' } } }],
  [{ property: 'p', constraints: { $undefined: true } }], [{ property: 'p', children: { $undefined: true } }],
  [{ property: 'p', constraints: { $undefined: true }, children: { $undefined: true } }],
  [{ property: 'p', children: [{ property: 'q', children: [{ property: 'r', children: [{ property: 's', children: [{ property: 't', constraints: { x: 'deep' } }] }] }] }] }],
];
const deep = (n) => { let node = { property: 'leaf', constraints: { x: 'm' } }; for (let i = 0; i < n; i++) node = { property: `n${i}`, children: [node] }; return [node]; };
trees.push(deep(50), deep(500));
trees.push(Array.from({ length: 300 }, (_, i) => ({ property: `f${i}`, constraints: { [`c${i}`]: `m${i}`, [i]: `i${i}` } })));
for (const errors of trees) {
  add('validationExceptionOf', [errors]);
  for (const parent of ['', 'p', 'a.b', '0', ' ', 'ü', u(0xd800)]) add('flattenValidationErrorsOf', [errors, parent]);
}
// parent: left out or undefined takes the default ''; anything but a string is refused by the shim.
const one = [{ property: 'a', constraints: { k: 'm' } }];
lines.push(JSON.stringify({ fn: 'flattenValidationErrorsOf', args: [one] }));
for (const parent of [{ $undefined: true }, null, 0, 5, false, true, {}, ['x', 'y'], { $num: 'NaN' }]) add('flattenValidationErrorsOf', [one, parent]);
// Results-only markers as constraints (RegExp, Error: no enumerable own values; function, symbol: refused).
for (const c of [{ $regexp: '/x/g' }, { $error: 'boom' }, { $function: 'f' }, { $symbol: 'Symbol(s)' }]) add('validationExceptionOf', [[{ property: 'a', constraints: c }]]);
// Raw lines: constraint keys out of V8 order.
for (const raw of ['[{"property":"a","constraints":{"x":"1","2":"b","1":"a"}}]', '[{"property":"a","children":[{"property":"b","constraints":{"z":"m","1e0":"n","1":"o"}}]}]']) {
  lines.push(`{"fn":"validationExceptionOf","args":[${raw}]}`);
  lines.push(`{"fn":"flattenValidationErrorsOf","args":[${raw},"p"]}`);
}
// Shapes the shim refuses (`TypeError: invalid scenario`).
const bad = [{ $undefined: true }, null, {}, 'x', 1, { $set: [] }, { $map: [] }, [1], [null], [[]], [{}], [{ property: 1 }],
  [{ property: { $undefined: true } }], [{ property: 'a', constraints: [] }], [{ property: 'a', constraints: 'x' }],
  [{ property: 'a', constraints: { x: 1 } }], [{ property: 'a', constraints: { x: null } }], [{ property: 'a', constraints: { x: { $undefined: true } } }],
  [{ property: 'a', constraints: { $num: 'NaN' } }], [{ property: 'a', constraints: { $bigint: '1' } }], [{ property: 'a', constraints: u(0xd800) }],
  [{ property: 'a', constraints: { $object: { $x: 1 } } }], [{ property: 'a', children: {} }], [{ property: 'a', children: [1] }],
  [{ property: 'a', value: 1 }], [{ property: 'a', children: [{ property: 2 }] }], [{ $date: '2024-02-29T12:00:00.000Z' }],
  [{ $object: { $property: 'a' } }], [{ property: 'a', children: { $set: [] } }], [{ property: 'a', constraints: { $map: [] }, extra: 1 }]];
for (const errors of bad) {
  add('validationExceptionOf', [errors]);
  add('flattenValidationErrorsOf', [errors, '']);
}

writeFileSync(fileURLToPath(new URL('./edge.jsonl', import.meta.url)), `${lines.join('\n')}\n`);
console.log(`${lines.length} inputs`);
