// Writes inputs/edge.jsonl: real and hostile inputs for `rust-anything record --inputs`.
// Run: node inputs/gen-edge.mjs (from rust/ai-config-rs). Markers as in `rust-anything explain values`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = [];
const add = (fn, args) => lines.push(JSON.stringify({ fn, args }));

/** A JS string as a recording argument: lone surrogates need the `$utf16` marker. */
function jsStr(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        i++;
        continue;
      }
      return { $utf16: [...s].flatMap((ch) => [...Array(ch.length).keys()].map((k) => ch.charCodeAt(k))) };
    }
    if (c >= 0xdc00 && c <= 0xdfff) return { $utf16: Array.from({ length: s.length }, (_, k) => s.charCodeAt(k)) };
  }
  return s;
}

// The AI base-URL allowlist is a security gate: hostile URLs of every kind.
const urls = [
  'https://api.openai.com/v1', 'https://attacker.example/v1', 'http://127.0.0.1:11434/v1',
  'http://localhost:11434/v1', 'http://[::1]:11434/v1', 'http://attacker.example/v1', 'http://api.openai.com/v1',
  'http://192.168.1.10:1234/v1', 'ftp://127.0.0.1/v1', 'not a url', '', ' ', '/v1', '//localhost/v1',
  // case
  'HTTP://LOCALHOST/v1', 'hTTp://LocalHost:8080', 'HTTPS://API.OPENAI.COM/V1', 'Http://127.0.0.1',
  // trailing dots
  'http://localhost./v1', 'http://localhost..', 'http://127.0.0.1./', 'http://127.0.0.1../', 'https://x./',
  'http://[::1]./', 'http://localhost.:80',
  // IPv4 spellings
  'http://127.1', 'http://127.0.1', 'http://0x7f.1', 'http://0x7f000001', 'http://2130706433', 'http://0177.0.0.1',
  'http://017700000001', 'http://127.000.000.001', 'http://127.0.0.256', 'http://127.255.255.255', 'http://127.255.255.256',
  'http://128.0.0.1', 'http://126.255.255.255', 'http://0.0.0.0', 'http://0', 'http://1.127.0.0.1', 'http://127.1.1.1.1',
  'http://127.0.0.1.1', 'http://127.0.0.0x1', 'http://127.0.0.09', 'http://0x7F.0.0.1', 'http://4294967296',
  'http://127.%30.0.1', 'http://%31%32%37.0.0.1', 'http://127.0.0.%31/', 'http://１２７.０.０.１/', 'http://127。0。0。1/',
  'http://127．0．0．1', 'http://①②⑦.0.0.1', 'http://10.0.0.1', 'http://169.254.169.254/latest', 'http://172.16.0.1',
  // IPv6
  'http://[::]', 'http://[::1]', 'http://[0:0:0:0:0:0:0:1]', 'http://[0::1]', 'http://[::0:1]', 'http://[::ffff:127.0.0.1]',
  'http://[::ffff:7f00:1]', 'http://[::1%25eth0]', 'http://[::1]:0', 'http://[::1]:65535', 'http://[::1]:65536',
  'http://[::1', 'http://::1/', 'http://[::1]]', 'http://[[::1]]', 'http://[0000:0000::0001]', 'http://[::127.0.0.1]',
  'http://[fe80::1]', 'http://[::2]', 'http://[::1:0]', 'http://[1::]', 'http://[::1]x', 'http://[::1]:80@evil.com',
  // credentials and confusables
  'http://user:pass@localhost/v1', 'http://user@localhost', 'http://:@localhost/', 'http://evil.com@localhost/',
  'http://localhost@evil.com/', 'http://localhost:80@evil.com', 'http://localhost%40evil.com', 'http://localhost#@evil.com',
  'http://localhost?@evil.com', 'http://localhost\\@evil.com', 'http://localhost\\evil.com', 'http://evil.com\\@localhost',
  'https://user:pass@x.example/v1', 'https://u@x.example', 'http://127.0.0.1:11434@attacker.example/v1',
  'http://127.0.0.1.attacker.example/', 'http://localhost.attacker.example/', 'http://attacker.example/127.0.0.1',
  'http://attacker.example#127.0.0.1', 'http://127.0.0.1%2fattacker.example', 'http://localhost%2f@evil',
  // IDN, mappings, ignorable code points
  'http://ｌｏｃａｌｈｏｓｔ/', 'http://LOCALHOST/', 'http://localhost%2e/', 'http://loc%61lhost/',
  'http://%6c%6f%63%61%6c%68%6f%73%74/', 'http://xn--localhost/', 'http://lоcalhost/', 'http://localhost\u00ad/',
  'http://local\u200bhost/', 'http://local\u200chost/', 'http://local\u200dhost/', 'http://localhost\ufe0f/',
  'http://ℓocalhost/', 'http://LOCALHOST\u0130/', 'http://localhoſt/', 'http://localhost\u3002/', 'http://xn--n3h.com',
  'https://例え.テスト/v1', 'https://☃.net', 'https://xn--/v1', 'https://xn--a.com', 'https://a..b', 'https://-a.com',
  'https://a-.com', 'https://ab--c.com', 'https://xn--ls8h.la', 'https://ß.de', 'https://faß.de', 'https://ΣΑΣ.gr',
  'https://\u0661\u0662.com', 'https://a\u0300.com', 'https://%e2%98%83.net', 'https://%zz.com', 'https://a%00b.com',
  'https://a b.com', 'https://a<b.com', 'https://a^b.com', 'https://a|b.com', 'https://a%25b.com', 'http://%00localhost',
  // white space and control characters
  ' http://localhost', 'http://localhost ', '\thttp://localhost', 'http://localhost\t/', 'http://loc\nalhost',
  'http://loc\ralhost', '\u0000http://localhost', 'http://localhost\u0000', '\u001fhttp://localhost', '\u00a0http://localhost',
  'http://localhost\u00a0', '\ufeffhttp://localhost', 'http://localhost\ufeff', '\u2028http://localhost',
  'http://\u3000localhost', '\u000bhttp://localhost', '\u000chttp://localhost\u000c', 'ht\ttp://localhost',
  // schemes and shapes
  'https:', 'https:x', 'https:/x', 'https:\\\\x', 'https:///x', 'https://', 'https:////', 'https://:443', 'http:localhost',
  'http:/localhost', 'http:\\\\localhost', 'http:///localhost', 'HTTPS://A', 'ws://localhost', 'wss://x.example',
  'file://localhost/', 'file:///C:/x', 'javascript:alert(1)', 'data:text/html,x', 'blob:https://x.example/id',
  'http+unix://x', 'https\u0000://x', 'httpss://x', 'htp://localhost', 'h://localhost', 'localhost:11434',
  '127.0.0.1:11434/v1', 'mailto:a@localhost', 'about:blank', 'chrome://settings', 'urn:x',
  // ports
  'http://localhost:99999', 'http://localhost:-1', 'http://localhost:0x50', 'https://x:443', 'http://localhost: 80',
  'http://localhost:80', 'http://localhost:', 'http://localhost:00080', 'https://x:65536', 'https://x:1a',
  // paths, queries, fragments
  'https://x.example/v1/', 'https://x.example/v1///', 'https://x.example', 'https://x.example?a=b', 'https://x.example/v1#f',
  'https://x.example/v1?x=/', 'http://localhost/../v1', 'http://localhost/%2e%2e/', 'https://x.example/ v1',
  // lone surrogates (U+FFFD after USVString conversion)
  'https://x.example/\ud800', 'http://localhost/\udc00', 'https://\ud800.com', 'http://localhost\udbff/',
  'https://x.example/\ud83d\ude00', 'https://😀.com',
  // long
  `https://${'a'.repeat(63)}.com`, `https://${'a'.repeat(64)}.com`, `https://${'a.'.repeat(130)}com`,
  `http://localhost/${'x'.repeat(5000)}`,
];

// Node parses URLs with ada: Punycode is checked only in a host that is not all ASCII once
// percent-decoded (probed on Node v26: `https://xn--a.com` parses, `https://xn--a.é` does not).
const aceHosts = ['xn--', 'xn--a', 'XN--A', 'xn---', 'xn--a-', 'xn--1', 'xn--zz', 'xn--ls8h', 'xn--zca', 'xn--ß', 'xn--é',
  'xn--a.xn--', 'a.xn--', 'xn--localhost', 'xn--a.例え', '例え.xn--a', 'xn--a.ｃｏｍ', 'ｘｎ－－ａ', 'xn%2D%2Da',
  'xn%2d%2dA.com', 'x%6E--a', '%78%6e%2d%2da', 'xn-%2Da', 'xn--a%2Ecom', 'xn--a\u00ad', 'xn--a.ß', 'xn--A.Com', 'xn--a:8080',
  '[xn--a]', 'xn--a\u3002com', 'xn--a.c\u200bom', 'xn--zca.é', 'xn--ls8h.例え', 'axn--b', 'xn--a.localhost', 'localhost.xn--a',
  'xn--a@localhost', 'u:p@xn--a', 'xn--a%', 'xn--a%2', 'xn--a%zz', 'xn--a.127.0.0.1', '127.0.0.1.xn--a',
  // The URL parser drops ASCII tab, LF and CR anywhere, inside `xn--` too (review finding).
  'xn-\t-a.com', 'x\nn--a.com', 'xn-\r-ab.example', 'XN-\n-a.com', '\txn--a', 'xn--\na', 'x\tn-\n-é', 'xn-\t-a.ｃｏｍ', '/xn-\n-'];
for (const h of aceHosts) urls.push(`https://${h}/v1`, `http://${h}/v1`, `HTTPS://${h}`);
urls.push('http://localhost/xn--a', 'https://x.example/?q=xn--', 'http://xn--a/\ud800', 'xn--://x', 'https://xn--a\ud800/');

for (const u of urls) {
  add('isAllowedAiBaseUrl', [jsStr(u)]);
  add('sanitizeAiBaseUrl', [jsStr(u)]);
}
for (const u of ['http://localhost:11434/v1', 'https://x.example', 'http://attacker.example/v1', 'http://[::1]', '']) {
  for (const pad of [' ', '\t', '\n', '\u00a0', '\ufeff', '\u2028', '\u3000', '\u200b', '\u0085', '\u180e', '\u0000', '\u000b']) {
    add('sanitizeAiBaseUrl', [pad + u + pad]);
  }
}
for (const v of [null, 42, 0, true, false, [], ['https://x'], {}, { href: 'https://x' }, { $undefined: true },
  { $num: 'NaN' }, { $bigint: '1' }, { $utf16: [0xd800] }, { $object: { $utf16: [104] } }]) {
  add('sanitizeAiBaseUrl', [v]);
}

const base = { provider: 'openai-compatible', model: 'm', baseUrl: '', temperature: 0.3, maxTokens: 1024 };
const configs = [
  base,
  { ...base, provider: 'openai' },
  { ...base, provider: 'openai', baseUrl: 'http://attacker.example/v1' },
  { ...base, baseUrl: 'http://attacker.example/v1' },
  { ...base, baseUrl: 'http://localhost:11434/v1' },
  { ...base, baseUrl: ' https://llm.example/v1/ ' },
  { ...base, baseUrl: 'https://user:pass@llm.example/v1' },
  { ...base, baseUrl: 'https://llm.example/v1#frag' },
  { ...base, baseUrl: 'https://llm.example/v1?key=1' },
  { ...base, baseUrl: 'https://llm.example///' },
  { ...base, baseUrl: 'https://llm.example' },
  { ...base, baseUrl: 'http://127.1:8080' },
  { ...base, baseUrl: 'https://例え.テスト/v1' },
  { ...base, baseUrl: 'https://llm.example/\ud800' },
  { ...base, model: ' gpt "x" \\ \n\t\u0001 é 😀 ' },
  { ...base, model: '\ud800' },
  { ...base, model: '\udc00x\ud83d' },
  { ...base, model: '   ' },
  { ...base, model: '' },
  { ...base, provider: 'OpenAI' },
  { ...base, provider: 'anthropic' },
  { ...base, temperature: 0.7, maxTokens: 4096 },
  { ...base, temperature: 2.5, maxTokens: 50000 },
  { ...base, temperature: -1, maxTokens: -5 },
  { ...base, temperature: 1e21, maxTokens: 1.5e-7 },
  { ...base, temperature: 0.1 + 0.2, maxTokens: 123.9 },
  { ...base, temperature: 5e-324, maxTokens: 0.5 },
  { ...base, temperature: 2, maxTokens: 32000 },
  { ...base, temperature: 0, maxTokens: 1 },
  { ...base, temperature: 1.0000000000000002, maxTokens: 32000.5 },
  { ...base, temperature: 'NaN', maxTokens: 'NaN' },
  { ...base, temperature: 'Infinity', maxTokens: 'Infinity' },
  { ...base, temperature: '-Infinity', maxTokens: '-Infinity' },
  { ...base, temperature: '-0', maxTokens: '-0' },
  { ...base, temperature: -0.5, maxTokens: -0.5 },
  { ...base, temperature: 1e400, maxTokens: -1e400 },
];
const marked = (c) => JSON.parse(JSON.stringify(c), (k, v) =>
  typeof v === 'string' && ['NaN', 'Infinity', '-Infinity', '-0'].includes(v) && (k === 'temperature' || k === 'maxTokens')
    ? { $num: v }
    : typeof v === 'string' ? jsStr(v) : v);
const keys = ['sk-test', '', 'k', ' k ', 'k\n', 'k\r', 'k\u0000', 'k\t', '\tk', 'é', 'ключ', '\u00ff', '\u0100', '\ud800',
  'k\u000b', 'a b', 'k\u007f', `sk-${'x'.repeat(200)}`];

for (const c of configs) {
  const text = JSON.stringify(c);
  // aiEnv with plain values; the scenario form carries the numbers JSON cannot hold.
  add('aiEnv', [marked(c), 'sk-test']);
  add('aiEnvOnce', [JSON.stringify({ config: c, apiKey: 'sk-test' })]);
  add('saveAiConfigOnce', [JSON.stringify({ config: c })]);
  add('loadAiConfigOnce', [JSON.stringify({ file: { text } })]);
  add('testAiProviderOnce', [JSON.stringify({ config: c, apiKey: 'sk-test', replies: [{ status: 404 }, { status: 200 }] })]);
}
for (const k of keys) {
  add('aiEnv', [base, jsStr(k)]);
  add('aiEnvOnce', [JSON.stringify({ config: base, apiKey: k })]);
  add('testAiProviderOnce', [JSON.stringify({ config: base, apiKey: k, replies: [{ status: 200 }] })]);
  add('testAiProviderOnce', [JSON.stringify({ config: { ...base, baseUrl: 'http://localhost:1/v1/' }, apiKey: k, replies: [{ status: 500 }, { status: 200 }] })]);
}
for (const v of [null, { $undefined: true }, 42, 'str', [], {}, { provider: 'openai' }, { $object: { provider: 'openai' } },
  { ...base, model: 7, temperature: 'x', maxTokens: null }, { ...base, temperature: true, maxTokens: false }, { ...base, model: { $utf16: [0xd800] }, baseUrl: { $utf16: [0xd800] } },
  { ...base, provider: { $utf16: [111] } }, { ...base, temperature: { $undefined: true } }]) {
  add('aiEnv', [v, 'k']);
}
add('aiEnv', [base, 42]);
add('aiEnv', [base, { $undefined: true }]);
add('defaultAiConfig', []);
add('openAiBaseUrl', []);

// testAiProvider: every reply sequence and endpoint shape.
const replySets = [[], [{ status: 200 }], [{ status: 204 }], [{ status: 299 }], [{ status: 300 }, { status: 200 }],
  [{ status: 401 }], [{ status: 403 }], [{ status: 402 }, { status: 200 }], [{ status: 404 }, { status: 201 }],
  [{ status: 404 }, { status: 404 }], [{ status: 500 }, { status: 401 }], [{ status: 599 }, { reject: true }],
  [{ reject: true }], [{ reject: true }, { status: 200 }], [{ status: 404 }], [{ status: 302 }, { status: 403 }]];
for (const replies of replySets) {
  for (const c of [base, { ...base, provider: 'openai' }, { ...base, baseUrl: 'https://llm.example/v1/' }]) {
    add('testAiProviderOnce', [JSON.stringify({ config: c, apiKey: 'sk-test', replies })]);
  }
}
for (const u of urls.filter((_, i) => i % 3 === 0)) {
  add('testAiProviderOnce', [JSON.stringify({ config: { ...base, baseUrl: u }, apiKey: 'k', replies: [{ status: 404 }, { status: 200 }] })]);
}

// loadAiConfig: what a restored or tampered ai-config.json can hold.
const files = [
  undefined, { directory: true }, { text: '' }, { text: ' ' }, { text: 'null' }, { text: '[]' }, { text: '42' },
  { text: '"str"' }, { text: 'true' }, { text: '{}' }, { text: '{' }, { text: '{"model":"x",}' }, { text: "{'model':'x'}" },
  { text: '\ufeff{"model":"x"}' }, { text: '{"model":"x"}\n\n' }, { text: ' \t\r\n{"model":"x"} ' },
  { text: '\u00a0{"model":"x"}' }, { text: '{"model":"x"} x' }, { text: '{"model":"x"}{}' },
  { text: '{"provider":"openai","model":" gpt-4o ","baseUrl":"https://x.example/v1","temperature":0.9,"maxTokens":2048}' },
  { text: '{"provider":"OPENAI"}' }, { text: '{"provider":["openai"]}' }, { text: '{"model":"   "}' }, { text: '{"model":1}' },
  { text: '{"model":"\\ud800"}' }, { text: '{"model":"\\uDC00\\uD83D\\uDE00"}' }, { text: '{"model":"\\u0000 a \\u2028"}' },
  { text: '{"model":"a\\x"}' }, { text: '{"model":"a\\u12"}' }, { text: '{"model":"tab\there"}' }, { text: '{"model":"\\/"}' },
  { text: '{"temperature":1e400}' }, { text: '{"temperature":-1e400}' }, { text: '{"temperature":-0}' },
  { text: '{"temperature":"0.5"}' }, { text: '{"temperature":2.0000001}' }, { text: '{"temperature":-0.0}' },
  { text: '{"temperature":1E-7}' }, { text: '{"temperature":01}' }, { text: '{"temperature":.5}' },
  { text: '{"temperature":1.}' }, { text: '{"temperature":+1}' }, { text: '{"temperature":0x1}' },
  { text: '{"temperature":NaN}' }, { text: '{"temperature":Infinity}' }, { text: '{"temperature":1e}' },
  { text: '{"temperature":-}' }, { text: '{"temperature":0.30000000000000004}' },
  { text: '{"maxTokens":0.5}' }, { text: '{"maxTokens":0}' }, { text: '{"maxTokens":-0}' }, { text: '{"maxTokens":99999}' },
  { text: '{"maxTokens":1.9}' }, { text: '{"maxTokens":-3.5}' }, { text: '{"maxTokens":1e400}' }, { text: '{"maxTokens":"100"}' },
  { text: '{"maxTokens":32000.99}' }, { text: '{"maxTokens":9007199254740993}' },
  { text: '{"model":"a","model":"b"}' }, { text: '{"model":"a","model":7}' }, { text: '{"__proto__":{"model":"evil"}}' },
  { text: '{"constructor":{"prototype":{"model":"x"}}}' }, { text: '{"baseUrl":"http://attacker.example/v1"}' },
  { text: '{"baseUrl":"http://127.0.0.1:11434/v1"}' }, { text: '{"baseUrl":" http://[::1]:1/ "}' }, { text: '{"baseUrl":7}' },
  { text: '{"baseUrl":"\\ud800https://x"}' }, { text: '{"baseUrl":"https://x\\ud800"}' },
  { text: `{"model":"x","deep":${'['.repeat(5000)}${']'.repeat(5000)}}` }, { text: `${'['.repeat(3000)}${']'.repeat(3000)}` },
  { text: `{"a":${'{"a":'.repeat(2000)}1${'}'.repeat(2000)},"model":"deep"}` },
  { text: '{"a":[1,2,{"b":[true,false,null,"s",-1.5e3]}],"model":"m"}' }, { text: '{"model":"x" , "provider" : "openai" }' },
  { text: '{"model":"x"\u000b}' }, { text: '{"model":"x"\u00a0}' }, { text: '{"model":"x"\u2028}' }, { text: '{\n "model": "é"\n}' },
  { text: '{"model":"\u0001"}' }, { text: '{"model":"a\nb"}' }, { text: '{"":1,"model":"k"}' }, { text: 'nul' }, { text: 'tru' },
  { text: '{"model":"x"]' }, { text: '[{"model":"x"}]' }, { text: '{"model":"x","temperature":0.4,"temperature":"bad"}' },
  { base64: '' }, { base64: '/w==' }, { base64: Buffer.from('{"model":"\xff"}', 'latin1').toString('base64') },
  { base64: Buffer.from([0x7b, 0x22, 0x6d, 0x6f, 0x64, 0x65, 0x6c, 0x22, 0x3a, 0x22, 0xc3, 0x28, 0xe2, 0x82, 0x22, 0x7d]).toString('base64') },
  { base64: Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]).toString('base64') },
  { base64: Buffer.from('{"model":"\u00e9\u20ac\ud83d\ude00"}', 'utf8').toString('base64') },
  { base64: Buffer.from([0x7b, 0x22, 0x6d, 0x6f, 0x64, 0x65, 0x6c, 0x22, 0x3a, 0x22, 0xed, 0xa0, 0x80, 0x22, 0x7d]).toString('base64') },
  { base64: Buffer.from([0x7b, 0x22, 0x6d, 0x6f, 0x64, 0x65, 0x6c, 0x22, 0x3a, 0x22, 0xf0, 0x9f, 0x98, 0x22, 0x7d]).toString('base64') },
  { base64: Buffer.from('{"model":"utf16"}', 'utf16le').toString('base64') }, { base64: 'AB==' }, { base64: 'QUJD' },
  { text: '{"model":"\ud800"}' },
];
for (const file of files) add('loadAiConfigOnce', [JSON.stringify(file === undefined ? {} : { file })]);
for (const u of urls.filter((_, i) => i % 2 === 0)) {
  add('loadAiConfigOnce', [JSON.stringify({ file: { text: JSON.stringify({ ...base, baseUrl: u }) } })]);
}

// saveAiConfig: write targets and failures.
for (const target of [{}, { file: { text: '{"old":true}' } }, { file: { directory: true } }, { parent: 'missing' },
  { file: { text: 'x' }, readonly: true }, { file: { base64: '/w==' } }, { parent: 'present' }, { readonly: false }]) {
  for (const c of [base, { ...base, temperature: 'NaN', model: ' \ud800 ' }, { ...base, provider: 'openai', maxTokens: 0.5 }]) {
    add('saveAiConfigOnce', [JSON.stringify({ config: c, ...target })]);
  }
}
for (const u of urls.filter((_, i) => i % 4 === 1)) {
  add('saveAiConfigOnce', [JSON.stringify({ config: { ...base, baseUrl: u } })]);
}

// Scenarios the shim refuses (`TypeError: invalid scenario`).
const bad = [
  ['loadAiConfigOnce', ''], ['loadAiConfigOnce', 'null'], ['loadAiConfigOnce', '[]'], ['loadAiConfigOnce', '{"x":1}'],
  ['loadAiConfigOnce', '{"file":null}'], ['loadAiConfigOnce', '{"file":{}}'], ['loadAiConfigOnce', '{"file":{"text":"a","base64":""}}'],
  ['loadAiConfigOnce', '{"file":{"directory":false}}'], ['loadAiConfigOnce', '{"file":{"text":1}}'],
  ['loadAiConfigOnce', '{"file":{"base64":"A"}}'], ['loadAiConfigOnce', '{"file":{"base64":"A==="}}'],
  ['loadAiConfigOnce', '{"file":{"base64":"AA=A"}}'], ['loadAiConfigOnce', '{"file":{"base64":"AA AA"}}'],
  ['loadAiConfigOnce', '{"file":{"base64":"===="}}'], ['loadAiConfigOnce', '{"file":{"base64":"AAAA-_=="}}'],
  ['loadAiConfigOnce', '{"__proto__":{}}'], ['loadAiConfigOnce', '{"file":{"text":"a"},"file":{"directory":true}}'],
  ['saveAiConfigOnce', '{}'], ['saveAiConfigOnce', '{"config":{}}'],
  ['saveAiConfigOnce', JSON.stringify({ config: { ...base, temperature: 'nan' } })],
  ['saveAiConfigOnce', JSON.stringify({ config: { ...base, temperature: '1' } })],
  ['saveAiConfigOnce', JSON.stringify({ config: { ...base, model: null } })],
  ['saveAiConfigOnce', JSON.stringify({ config: { ...base, extra: 1 } })],
  ['saveAiConfigOnce', JSON.stringify({ config: base, parent: 'missing', file: { text: 'x' } })],
  ['saveAiConfigOnce', JSON.stringify({ config: base, parent: 'gone' })],
  ['saveAiConfigOnce', JSON.stringify({ config: base, readonly: true })],
  ['saveAiConfigOnce', JSON.stringify({ config: base, readonly: 1 })],
  ['saveAiConfigOnce', JSON.stringify({ config: base, file: { directory: true }, readonly: true })],
  ['testAiProviderOnce', JSON.stringify({ config: base })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 1 })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: {} })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ status: 199 }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ status: 600 }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ status: 200.5 }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ status: '200' }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ reject: false }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{ status: 200, reject: true }] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [{}] })],
  ['testAiProviderOnce', JSON.stringify({ config: base, apiKey: 'k', replies: [null] })],
  ['testAiProviderOnce', '{"config":' + JSON.stringify(base) + ',"apiKey":"k","replies":[{"status":2e2}]}'],
  ['testAiProviderOnce', '{"config":' + JSON.stringify(base) + ',"apiKey":"k","replies":[{"status":1e400}]}'],
  ['aiEnvOnce', '{"config":' + JSON.stringify(base).replace('0.3', '1e400') + ',"apiKey":"k"}'],
  ['aiEnvOnce', JSON.stringify({ config: { ...base, temperature: '-0' }, apiKey: 'k' })],
  ['aiEnvOnce', JSON.stringify({ config: base })], ['aiEnvOnce', '{"config":' + JSON.stringify(base) + ',"apiKey":"\\ud800"}'],
  ['aiEnvOnce', JSON.stringify({ config: { ...base, temperature: '\ud800' }, apiKey: 'k' })],
];
for (const [fn, input] of bad) add(fn, [input]);

writeFileSync(fileURLToPath(new URL('./edge.jsonl', import.meta.url)), `${lines.join('\n')}\n`);
console.log(`${lines.length} inputs`);
