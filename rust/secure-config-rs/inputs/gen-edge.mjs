// Writes inputs/edge.jsonl for `rust-anything record --inputs` (run: node inputs/gen-edge.mjs from rust/secure-config-rs).
// Scenarios for `secureConfigOnce` (see apps/desktop/src/secure-config.bridge.ts) and keys for `maskApiKey`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = [];
const add = (fn, args) => lines.push(JSON.stringify({ fn, args }));
const once = (s) => add('secureConfigOnce', [JSON.stringify(s)]);
const u = (...units) => ({ $utf16: units });

// maskApiKey: empty, short, exactly 4/5, long, UTF-16 slicing (surrogate pairs, lone surrogates).
for (const k of ['', 'a', 'abc', 'abcd', 'abcde', 'sk-1234567890', ' ', '    x', 'ключ-абвгд', '😀😀', 'ab😀', 'a😀b', '\u0000\u0000\u0000\u0000\u0000', 'x'.repeat(1000)]) add('maskApiKey', [k]);
for (const k of [u(0x61, 0xd800), u(0xdc00, 0x61, 0x62, 0x63, 0x64), u(0x61, 0x62, 0x63, 0xd83d, 0xde00, 0xd800)]) add('maskApiKey', [k]);

const PREFIX = Buffer.from('fake-safeStorage:', 'utf8');
const enc = (text) => Buffer.concat([PREFIX, Buffer.from(text, 'utf8')]).toString('base64');
const secureFile = (payload, encryption = 'safeStorage', extra = {}) => ({ text: JSON.stringify({ version: 1, encryption, payload, ...extra }, null, 2) + '\n' });
const full = { csrfSecret: 'c'.repeat(64), totpEncryptionKey: 't'.repeat(64), aiApiKey: 'sk-live' };

// The encrypted file: what decrypts and how the payload is spread onto { aiApiKey: '' }.
const payloads = [
  JSON.stringify(full), JSON.stringify({ csrfSecret: 'c', totpEncryptionKey: 't' }), JSON.stringify({ ...full, extra: 1, nested: { b: 1, 2: [1, { z: null }], 1: 'x' } }),
  JSON.stringify({ z: 1, 10: 'ten', 2: 'two', aiApiKey: 'k', a: true }), '{"aiApiKey":"a","aiApiKey":"b","x":1,"x":2}', '{"__proto__":{"x":1},"csrfSecret":"c"}',
  '"ab"', '"😀"', '[1,"two",null]', '[]', '{}', '1', '-0', '1e400', 'true', 'null', '"\\ud800x"', '{"csrfSecret":"\\ud800","aiApiKey":"\\udc00"}',
  '{"aiApiKey":0}', '{"aiApiKey":null}', '{"aiApiKey":[]}', ' {"csrfSecret":"c"} ', '{"a":1e21,"b":1e-7,"c":0.1,"d":-1.5e300,"e":123456789012345680000}',
  'not json', '{"a":', '', '\ufeff{}', '{"k":"\u2028\u0007\\n"}',
];
for (const p of payloads) {
  once({ keystore: 'available', secure: secureFile(enc(p)), call: 'load' });
}
once({ keystore: 'unavailable', secure: secureFile(enc(JSON.stringify(full))), call: 'load' });
once({ keystore: 'unavailable', secure: secureFile(enc(JSON.stringify(full))), fallback: { text: JSON.stringify(full) }, call: 'load' });
// Invalid UTF-8 after the prefix (decryptString gives U+FFFD), and a payload of raw bytes.
const raw = (bytes) => Buffer.concat([PREFIX, Buffer.from(bytes)]).toString('base64');
for (const b of [[0x22, 0xff, 0x22], [0x22, 0xed, 0xa0, 0x80, 0x22], [0x22, 0xe2, 0x82, 0x22], [0x22, 0xf0, 0x9f, 0x98, 0x22], [0x7b, 0x7d]]) once({ keystore: 'available', secure: secureFile(raw(b)), call: 'load' });
// Base64 the Node way: URL-safe alphabet, whitespace and junk skipped, decoding stops at '='.
const good = enc(JSON.stringify({ csrfSecret: 'c' }));
for (const p of [good.replace(/\+/g, '-').replace(/\//g, '_'), good.replace(/(.{4})/g, '$1 \n'), good.replace(/=+$/, ''), good + '====junk', good.slice(0, 8) + '$%.' + good.slice(8), '=' + good, good.slice(0, -2), good.slice(0, 7) + '=' + good.slice(7), good + 'x', 'é' + good]) {
  once({ keystore: 'available', secure: secureFile(p), call: 'load' });
}
// payload as Buffer.from(object): arrays, {type:'Buffer',data}, array-likes; and other values.
const bytes = [...Buffer.from(raw(Buffer.from('{"csrfSecret":"arr"}')), 'base64')];
const asStrings = bytes.map(String);
for (const payload of [bytes, asStrings, bytes.map((b) => b + 256), { type: 'Buffer', data: bytes }, { length: bytes.length, ...Object.fromEntries(bytes.map((b, i) => [i, b])) },
  { length: bytes.length + 0.5, ...Object.fromEntries(bytes.map((b, i) => [i, b])) }, { length: 3 }, { length: '2' }, { length: -1 }, { type: 'Buffer', data: 'x' }, { a: 1 }, 123, null, true, [], [[5]], bytes.map((b) => [b])]) {
  once({ keystore: 'available', secure: { text: JSON.stringify({ encryption: 'safeStorage', payload }) }, call: 'load' });
}
// Bytes past 2^53 given as radix strings (2^57 + 17 rounds once, to a byte of 32 = ' '), nested
// arrays joined, missing array-like indexes (zero bytes), and lengths no buffer can hold.
const spaced = [...Buffer.from(raw(Buffer.from('{"csrfSecret":"a b"}')), 'base64')];
const big = 2n ** 57n + 17n;
for (const payload of [...['0x' + big.toString(16), '0o' + big.toString(8), '0b' + big.toString(2)].map((x) => spaced.map((b) => (b === 32 ? x : b))),
  spaced.map((b) => [[b]]), spaced.map((b) => [String(b), []]), { length: spaced.length + 2, ...Object.fromEntries(spaced.map((b, i) => [i, b])) }, { length: 2 ** 53 }, { length: 1e300 }]) {
  once({ keystore: 'available', secure: { text: JSON.stringify({ encryption: 'safeStorage', payload }) }, call: 'load' });
}
// A deep value in the fallback file: JSON.stringify with an indent runs out of stack (RangeError)
// far past the depth where V8 does (about 3000); shallow ones save.
for (const d of [100, 10000]) once({ keystore: 'unavailable', fallback: { text: `{"csrfSecret":${'['.repeat(d)}${']'.repeat(d)},"totpEncryptionKey":"t"}` }, call: 'load' });
// The file itself: other encryption values, bad JSON, wrong shapes (all fall through).
for (const text of ['', 'null', '[]', '"x"', '1', '{', '{"encryption":"safeStorage"}', '{"encryption":"plaintext-fallback","payload":"x"}', '{"encryption":"SafeStorage","payload":"' + good + '"}',
  '{"encryption":"safeStorage","payload":"' + good + '","encryption":"none"}', '\ufeff' + secureFile(good).text, '{"encryption":"safeStorage","payload":"bm90IGZha2U="}']) {
  once({ keystore: 'available', secure: { text }, call: 'load' });
  once({ keystore: 'available', secure: { text }, fallback: { text: '{"csrfSecret":"fb"}' }, call: 'load' });
}
once({ keystore: 'available', secure: { directory: true }, call: 'load' });
once({ keystore: 'available', secure: { base64: 'gICA/w==' }, call: 'load' });

// The fallback file: values kept, `??` defaults, legacy AI key truthiness, and its uncaught errors.
const fallbacks = [
  JSON.stringify(full), JSON.stringify({ csrfSecret: 'c' }), JSON.stringify({ totpEncryptionKey: 't' }), '{}', '{"csrfSecret":null,"totpEncryptionKey":null}', '{"csrfSecret":"","totpEncryptionKey":0}',
  '{"csrfSecret":false,"totpEncryptionKey":{"b":1,"1":[true,null,"x"]}}', '{"csrfSecret":[1,{"a":[]}],"totpEncryptionKey":{}}', '{"csrfSecret":1e400,"totpEncryptionKey":-0}',
  '{"csrfSecret":"\\ud800","totpEncryptionKey":"\\u0001\\u001f\\"\\\\/\\b\\f\\n\\r\\t\u2028é"}', '{"aiApiKey":0}', '{"aiApiKey":""}', '{"aiApiKey":"0"}', '{"aiApiKey":[]}', '{"aiApiKey":{}}', '{"aiApiKey":false}', '{"aiApiKey":null}', '{"aiApiKey":-0}', '{"aiApiKey":1e-400}',
  '[]', '[1]', '"str"', '1', 'true', 'false', '0', '{"csrfSecret":"a","csrfSecret":"b"}', '{"csrfSecret":1.5e-7,"totpEncryptionKey":123456789012345680000}',
  // JSON.parse errors (thrown out of loadOrCreateSecureSecrets).
  'null', '', ' ', '\t\n', '{', '}', '{bad', '{"a"', '{"a":', '{"a":1', '{"a":1,', '{"a":1,}', '{"a" 1}', '[', '[1', '[1,', '[1,]', '[1 2]', 'x', 'nul', 'tru', 'fals', 'nulls', 'trux', 't ', 'tr1', 'tr"', 'n1', 'f"x',
  '"abc', '"a\\x"', '"a\\u12"', '"a\\uZZZZ"', '"\\u', '"\\', '"a\nb"', '"\t"', '"abc\r', '-', '-a', '--1', '[-]', '1.', '1.e', '1e', '1e+', '1e+x', '[1e]', '01', '-01', '00', '{"a":01}', '0x1', '1.5.5', '1 2', '{}x', '{"a":1}}',
  '\ufeff{}', "{'a':1}", '"\u0000"', 'NaN', 'undefined', 'Infinity', '-Infinity', '[object Object]', 'NaN ', ' NaN', 'é', '😀x', '+1', '.5', '{"a":tx}', '[}', '{]', '{"a":]', '[1,,2]', '{,}', '{"a":1 "b"}', '{"a":1, 2}', '[1,"a" 3]',
  '\n\n {x', '[1,2\n,3 x', '\r\r{x', '\r\n\r\n{x', '\r{x', '{\r\n"a" 1}', 'a\r\n\r\nb x', 'x'.repeat(20), 'x'.repeat(21), 'x'.repeat(50), '[' + '1,'.repeat(20) + 'x]', '{"a":"' + 'x'.repeat(40) + '" x}',
  '0123456789ab0123456789{', '{"a":1}' + ' '.repeat(30) + 'x', '[' + '1,'.repeat(5) + 'x' + ',1'.repeat(10) + ']', ' '.repeat(15) + '}' + ' '.repeat(15), '1e400x', '"\\ud800"x', '{"\\ud800":1}x',
];
for (const text of fallbacks) {
  once({ keystore: 'unavailable', fallback: { text }, call: 'load' });
}
for (const text of [JSON.stringify(full), '{"csrfSecret":[1,{"b":2,"0":1}]}', '{"aiApiKey":"legacy"}', '{x']) once({ keystore: 'available', fallback: { text }, call: 'load' });
for (const b64 of ['77u/e30=', 'gICA', 'eyJjc3JmU2VjcmV0IjoiXID/In0=', '']) once({ keystore: 'unavailable', fallback: { base64: b64 }, call: 'load' });
once({ keystore: 'unavailable', fallback: { directory: true }, call: 'load' });
once({ keystore: 'available', fallback: { directory: true }, call: 'load' });
// Fresh secrets and failed writes.
for (const keystore of ['available', 'unavailable']) {
  once({ keystore, call: 'load' });
  once({ keystore, settings: 'missing', call: 'load' });
  once({ keystore, settings: 'present', secure: { directory: true }, fallback: { text: '{}' }, call: 'load' });
}
once({ keystore: 'unavailable', fallback: { text: '{}' }, secure: { text: 'x' }, call: 'load' });
once({ keystore: 'available', secure: { text: 'x' }, fallback: { text: '{"csrfSecret":"keep"}' }, call: 'load' });
once({ keystore: 'unavailable', secure: { directory: true }, call: 'load' });

// saveSecureSecrets: both stores, the F-D5 refusal, key order of the stripped copy, unusual strings, failed writes.
const saves = [
  { csrfSecret: 'c', totpEncryptionKey: 't', aiApiKey: '' }, { csrfSecret: 'c', totpEncryptionKey: 't', aiApiKey: 'sk-x' }, { aiApiKey: '', totpEncryptionKey: 't', csrfSecret: 'c' },
  { totpEncryptionKey: 't', aiApiKey: '', csrfSecret: 'c' }, { csrfSecret: '', totpEncryptionKey: '', aiApiKey: '' }, { csrfSecret: 'ключ 😀 \u2028', totpEncryptionKey: '"\\\n\u0001\u007f', aiApiKey: '' },
  { csrfSecret: '\ud800a', totpEncryptionKey: '\udfff', aiApiKey: '' }, { csrfSecret: 'c', totpEncryptionKey: 't', aiApiKey: ' ' }, { csrfSecret: 'c', totpEncryptionKey: 't', aiApiKey: '\ud800' },
];
for (const secrets of saves) {
  for (const keystore of ['available', 'unavailable']) once({ keystore, call: 'save', secrets });
}
const s0 = saves[0];
for (const keystore of ['available', 'unavailable']) {
  once({ keystore, settings: 'missing', call: 'save', secrets: s0 });
  once({ keystore, secure: { directory: true }, call: 'save', secrets: s0 });
  once({ keystore, fallback: { directory: true }, call: 'save', secrets: s0 });
  once({ keystore, secure: { text: 'old' }, fallback: { text: 'old' }, call: 'save', secrets: s0 });
}
// Scenarios the shim refuses.
for (const bad of ['', 'null', '{}', '{"keystore":"maybe","call":"load"}', '{"keystore":"available"}', '{"keystore":"available","call":"other"}', '{"keystore":"available","call":"load","x":1}',
  '{"keystore":"available","call":"load","secrets":{}}', '{"keystore":"available","call":"save"}', '{"keystore":"available","call":"save","secrets":{"csrfSecret":"a","totpEncryptionKey":"b"}}',
  '{"keystore":"available","call":"save","secrets":{"csrfSecret":"a","totpEncryptionKey":"b","aiApiKey":1}}', '{"keystore":"available","call":"load","secure":{"text":1}}',
  '{"keystore":"available","call":"load","secure":{"text":"a","base64":"b"}}', '{"keystore":"available","call":"load","settings":"missing","secure":{"text":"a"}}', '{"keystore":"available","call":"load","settings":"x"}',
  '{"keystore":"available","call":"load","fallback":{"directory":false}}', '[]']) add('secureConfigOnce', [bad]);

writeFileSync(fileURLToPath(new URL('./edge.jsonl', import.meta.url)), `${lines.join('\n')}\n`);
console.log(`${lines.length} inputs`);
