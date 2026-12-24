// Writes inputs/edge.jsonl: real and hostile inputs for `rust-anything record --inputs`.
// Run: node inputs/gen-edge.mjs (from rust/backup-config-rs). Markers as in `rust-anything explain values`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = [];
const add = (fn, args) => lines.push(JSON.stringify({ fn, args }));

// What a restored or tampered backup-config.json can hold, value by value.
const values = ['true', 'false', 'null', '0', '1', '""', '"false"', '"weekly"', '"Weekly"', '" weekly"', '"weekly "',
  '"daily"', '"hourly"', '["weekly"]', '{}', '[]', '"\\u0077eekly"', '"week\\u006cy"', '"weekly\\u0000"', '"\\ud800"',
  '14', '0', '-0', '0.5', '1', '1.9', '3.9', '-1', '-3.5', '99.9', '100', '100.5', '101', '9999', '1e400', '-1e400',
  '1e-400', '2.5e1', '1E2', '9007199254740993', '-0.0', '"14"', '"NaN"', 'true', '[14]', '{"a":1}', '0.9999999999999999',
  '1.0000000000000002', '99.99999999999999', '100.00000000000001', '4.9e-324', '1.7976931348623157e308'];
for (const key of ['automaticEnabled', 'interval', 'retentionCount']) {
  for (const v of values) add('loadBackupConfigOnce', [JSON.stringify({ file: { text: `{"${key}":${v}}` } })]);
}
const files = [
  undefined, { directory: true }, { text: '' }, { text: ' ' }, { text: 'null' }, { text: '[]' }, { text: '42' },
  { text: '"str"' }, { text: 'true' }, { text: 'false' }, { text: '{}' }, { text: '{' }, { text: '{"interval":"weekly",}' },
  { text: "{'interval':'weekly'}" }, { text: '\ufeff{"interval":"weekly"}' }, { text: '{"interval":"weekly"}\n\n' },
  { text: ' \t\r\n{"interval":"weekly"} ' }, { text: '\u00a0{"interval":"weekly"}' }, { text: '{"interval":"weekly"} x' },
  { text: '{"interval":"weekly"}{}' }, { text: '{"automaticEnabled":false,"interval":"weekly","retentionCount":7}' },
  { text: '{"automaticEnabled":false,"interval":"weekly","retentionCount":0}' },
  { text: '{"automaticEnabled":"yes","interval":"hourly","retentionCount":9999}' },
  { text: '{"interval":"weekly","interval":"daily"}' }, { text: '{"interval":"daily","interval":"weekly"}' },
  { text: '{"automaticEnabled":false,"automaticEnabled":true}' }, { text: '{"retentionCount":3,"retentionCount":"x"}' },
  { text: '{"__proto__":{"interval":"weekly"}}' }, { text: '{"__proto__":{"retentionCount":5},"retentionCount":6}' },
  { text: '{"constructor":{"prototype":{"interval":"weekly"}}}' },
  { text: '{"interval":"\\ud800","x":"\\udc00"}' }, { text: '{"x":"\\ud800","interval":"weekly"}' },
  { text: '{"interval":"weekly","x":"a\\x"}' }, { text: '{"interval":"weekly","x":"a\\u12"}' },
  { text: '{"interval":"weekly","x":"tab\there"}' }, { text: '{"interval":"weekly","x":"\u0001"}' },
  { text: '{"retentionCount":01}' }, { text: '{"retentionCount":.5}' }, { text: '{"retentionCount":1.}' },
  { text: '{"retentionCount":+1}' }, { text: '{"retentionCount":0x1}' }, { text: '{"retentionCount":NaN}' },
  { text: '{"retentionCount":Infinity}' }, { text: '{"retentionCount":1e}' }, { text: '{"retentionCount":-}' },
  { text: `{"interval":"weekly","deep":${'['.repeat(5000)}${']'.repeat(5000)}}` }, { text: `${'['.repeat(3000)}${']'.repeat(3000)}` },
  { text: `{"a":${'{"a":'.repeat(2000)}1${'}'.repeat(2000)},"interval":"weekly"}` },
  { text: '{"a":[1,2,{"b":[true,false,null,"s",-1.5e3]}],"interval":"weekly"}' },
  { text: '{"interval" : "weekly" , "retentionCount" : 3 }' }, { text: '{"interval":"weekly"\u000b}' },
  { text: '{"interval":"weekly"\u2028}' }, { text: '{\n  "automaticEnabled": false,\n  "interval": "weekly",\n  "retentionCount": 30\n}\n' },
  { text: '{"":1,"interval":"weekly"}' }, { text: 'nul' }, { text: 'tru' }, { text: '{"interval":"weekly"]' },
  { text: '[{"interval":"weekly"}]' }, { text: '{"retentionCount":5,"automaticEnabled":0}' },
  { base64: '' }, { base64: '/w==' }, { base64: Buffer.from('{"interval":"weekly","x":"\xff"}', 'latin1').toString('base64') },
  { base64: Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]).toString('base64') },
  { base64: Buffer.from('{"interval":"weekly","x":"\u00e9\u20ac\ud83d\ude00"}', 'utf8').toString('base64') },
  { base64: Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xed, 0xa0, 0x80, 0x22, 0x2c, 0x22, 0x69, 0x6e, 0x74, 0x65, 0x72,
    0x76, 0x61, 0x6c, 0x22, 0x3a, 0x22, 0x77, 0x65, 0x65, 0x6b, 0x6c, 0x79, 0x22, 0x7d]).toString('base64') },
  { base64: Buffer.from('{"interval":"weekly"}', 'utf16le').toString('base64') }, { base64: 'AB==' }, { base64: 'QUJD' },
  { text: '{"interval":"weekly","x":"\ud800"}' },
];
for (const file of files) add('loadBackupConfigOnce', [JSON.stringify(file === undefined ? {} : { file })]);

// saveBackupConfig: every number class for retentionCount, both booleans and intervals, and the write targets.
const counts = [0, '-0', 0.5, 1, 1.9, 3.9, 14, 99.9, 100, 100.5, 101, 1e9, -1, -3.5, -0.5, 'NaN', 'Infinity', '-Infinity',
  1e-300, 5e-324, 9007199254740993, 1.7976931348623157e308, 0.9999999999999999, 99.99999999999999, 2 ** 31, -(2 ** 31)];
for (const retentionCount of counts) {
  for (const automaticEnabled of [true, false]) {
    for (const interval of ['daily', 'weekly']) add('saveBackupConfigOnce', [JSON.stringify({ config: { automaticEnabled, interval, retentionCount } })]);
  }
}
const base = { automaticEnabled: true, interval: 'daily', retentionCount: 14 };
for (const target of [{}, { file: { text: '{"old":true}' } }, { file: { directory: true } }, { parent: 'missing' },
  { file: { text: 'x' }, readonly: true }, { file: { base64: '/w==' } }, { parent: 'present' }, { readonly: false }]) {
  for (const c of [base, { automaticEnabled: false, interval: 'weekly', retentionCount: 'NaN' }]) {
    add('saveBackupConfigOnce', [JSON.stringify({ config: c, ...target })]);
  }
}
add('defaultBackupConfig', []);

// Scenarios the shim refuses (`TypeError: invalid scenario`).
const bad = [
  ['loadBackupConfigOnce', ''], ['loadBackupConfigOnce', 'null'], ['loadBackupConfigOnce', '[]'], ['loadBackupConfigOnce', '{"x":1}'],
  ['loadBackupConfigOnce', '{"file":null}'], ['loadBackupConfigOnce', '{"file":{}}'],
  ['loadBackupConfigOnce', '{"file":{"text":"a","base64":""}}'], ['loadBackupConfigOnce', '{"file":{"directory":false}}'],
  ['loadBackupConfigOnce', '{"file":{"text":1}}'], ['loadBackupConfigOnce', '{"file":{"base64":"A"}}'],
  ['loadBackupConfigOnce', '{"file":{"base64":"A==="}}'], ['loadBackupConfigOnce', '{"file":{"base64":"AA=A"}}'],
  ['loadBackupConfigOnce', '{"file":{"base64":"AA AA"}}'], ['loadBackupConfigOnce', '{"file":{"base64":"===="}}'],
  ['loadBackupConfigOnce', '{"file":{"base64":"AAAA-_=="}}'], ['loadBackupConfigOnce', '{"__proto__":{}}'],
  ['loadBackupConfigOnce', '{"file":{"text":"a"},"file":{"directory":true}}'],
  ['saveBackupConfigOnce', '{}'], ['saveBackupConfigOnce', '{"config":{}}'],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, retentionCount: 'nan' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, retentionCount: '14' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, retentionCount: null } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, automaticEnabled: 'false' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, automaticEnabled: 0 } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, interval: 'hourly' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, interval: 'Weekly' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { ...base, extra: 1 } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: { automaticEnabled: true, interval: 'daily' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, parent: 'missing', file: { text: 'x' } })],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, parent: 'gone' })],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, readonly: true })],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, readonly: 1 })],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, file: { directory: true }, readonly: true })],
  ['saveBackupConfigOnce', '{"config":' + JSON.stringify(base).replace('14', '1e400') + '}'],
  ['saveBackupConfigOnce', JSON.stringify({ config: base, x: 1 })],
];
for (const [fn, input] of bad) add(fn, [input]);

writeFileSync(fileURLToPath(new URL('./edge.jsonl', import.meta.url)), `${lines.join('\n')}\n`);
console.log(`${lines.length} inputs`);
