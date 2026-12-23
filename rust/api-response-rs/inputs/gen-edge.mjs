// Edge inputs for `parsePaging(page, pageSize)` in `apps/api/src/common/api-response.ts`;
// writes `edge.jsonl` next to this file. JS-only values use the bridge markers.
// Run: node rust/api-response-rs/inputs/gen-edge.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const U = { $undefined: true };
const values = [
  U, null, true, false, 0, 1, 2, 20, 99, 100, 101, 1000, -1, 1.5, 0.999, 2.0000000000000004, 1e21, 5e-324,
  9007199254740993, 1.7976931348623157e308, { $num: 'NaN' }, { $num: '-0' }, { $num: 'Infinity' }, { $num: '-Infinity' },
  '', ' ', '1', '2', ' 3 ', '\t4\n', '\u00a05\u3000', '\ufeff6', '\u20287\u2029', '\u180e8', '\u00859', '\u000b10\u000c',
  '100', '101', '1e2', '1E+2', '1e-0', '1.0', '1.', '.5', '5.', '+7', '-7', '--7', '+-7', '0', '-0', '00', '007',
  '0x10', '0X1f', '0x', '0xg', '-0x10', '0b101', '0B2', '0o17', '0O8', '0x1fffffffffffff1', '1_000', '1,000', '12abc',
  'Infinity', '+Infinity', '-Infinity', 'infinity', 'inf', 'NaN', 'null', 'true', 'abc', '3.0e0', '1e400', '-1e400',
  '1e-400', '4.5', '99.9999999999999999', '100.00000000000001', '2e1', '0.0e5', '٣', '３',
  { $utf16: [0x35, 0xd800] }, { $utf16: [0x31, 0x32] },
  [], [5], ['5'], ['1', '2'], [null], [U], [[3]], [[]], [true], [{ $num: '-0' }], [1e21], [{ $bigint: '7' }],
  [{ $date: '2024-01-01T00:00:00.000Z' }], [' 8 '], ['', ''], [{}], ['0x10'],
  {}, { a: '1' }, { length: 1 }, { $bigint: '5' }, { $date: '1970-01-01T00:00:00.005Z' }, { $date: 'Invalid' },
  { $map: [] }, { $set: [] }, { $regexp: { source: '5', flags: '' } }, { $bytes: [53] }, { $bytes: [49, 50] },
  { $buffer: [53] }, { $buffer: [49, 50] }, { $object: { $num: 1 } },
];
const cases = [];
for (const v of values) {
  cases.push({ fn: 'parsePaging', args: [v, v] });
  cases.push({ fn: 'parsePaging', args: [v] });
}
const pairs = [['2', '50'], ['3', '100'], ['1', '101'], [U, '5'], ['5', U], [1, 0], [0, 1], ['abc', '25']];
for (const args of pairs) cases.push({ fn: 'parsePaging', args });
cases.push({ fn: 'parsePaging', args: [] });

const file = fileURLToPath(new URL('./edge.jsonl', import.meta.url));
writeFileSync(file, `${cases.map((c) => JSON.stringify(c)).join('\n')}\n`);
console.log(`wrote ${cases.length} cases to ${file}`);
