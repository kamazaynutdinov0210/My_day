// Writes inputs/edge.jsonl: real-world and edge inputs for `record --inputs`.
// Run: node inputs/make-edge.mjs   (from rust/reminders-rs)
import { writeFileSync } from 'node:fs';

const lines = [];
const add = (fn, ...args) => lines.push(JSON.stringify({ fn, args }));
const sc = (fn, scenario) => add(fn, JSON.stringify(scenario));

// ---------- isAllowedPushEndpoint (security parity gate 3) ----------
const endpoints = [
  'https://fcm.googleapis.com/fcm/send/abc',
  'https://updates.push.services.mozilla.com/wpush/v2/x',
  'https://push.services.mozilla.com/x',
  'https://web.push.apple.com/x',
  'https://api.push.apple.com/3/device/x',
  'https://push.apple.com/x',
  'https://wns2-db5.notify.windows.com/w/?token=x',
  'https://notify.windows.com/w',
  'https://evilnotify.windows.com/w',
  'https://xfcm.googleapis.com/x',
  'https://fcm.googleapis.com.evil.example/fcm/send/abc',
  'https://fcm.googleapis.com@evil.example/x',
  'https://evil.example#@fcm.googleapis.com',
  'https://evil.example/?@fcm.googleapis.com',
  'https://user:pass@fcm.googleapis.com/x',
  'https://user@fcm.googleapis.com/x',
  'https://:pass@fcm.googleapis.com/x',
  'https://:@fcm.googleapis.com/x',
  'https://@fcm.googleapis.com/x',
  'HTTPS://FCM.GOOGLEAPIS.COM/X',
  'https://Fcm.GoogleApis.Com/x',
  'https://fcm.googleapis.com./x',
  'https://fcm.googleapis.com../x',
  'https://fcm.googleapis.com:443/x',
  'https://fcm.googleapis.com:0443/x',
  'https://fcm.googleapis.com:00443/x',
  'https://fcm.googleapis.com:8443/x',
  'https://fcm.googleapis.com:80/x',
  'https://fcm.googleapis.com:/x',
  'https://fcm.googleapis.com:99999/x',
  'https://fcm.googleapis.com:44a/x',
  'http://fcm.googleapis.com/fcm/send/abc',
  'wss://fcm.googleapis.com/x',
  'ftp://fcm.googleapis.com/x',
  'https:fcm.googleapis.com/x',
  'https:/fcm.googleapis.com/x',
  'https:\\\\fcm.googleapis.com\\x',
  '  https://fcm.googleapis.com/x  ',
  'https://fcm.goog\tleapis.com/x',
  'https://fcm.goog\nleapis.com/x',
  '\u0000https://fcm.googleapis.com/x',
  'https://fcm%2Egoogleapis.com/x',
  'https://fcm%2egoogleapis%2Ecom/x',
  'https://ｆｃｍ．ｇｏｏｇｌｅａｐｉｓ．ｃｏｍ/x',
  'https://fcm。googleapis。com/x',
  'https://fc\u00adm.googleapis.com/x',
  'https://web.push.apple.com\u3002/x',
  'https://xn--fcm-.googleapis.com/x',
  'https://xn--80ak6aa92e.push.apple.com/x',
  'https://пример.push.apple.com/x',
  'https://faß.push.apple.com/x',
  'https://a..push.apple.com/x',
  'https://fcm.googleapis.com.local/x',
  'https://push.apple.com.localhost/x',
  'https://x.internal/x',
  'https://localhost/x',
  'https://localhost./x',
  'https://LOCALHOST/x',
  'https://127.0.0.1/push',
  'https://127.1/push',
  'https://0x7f.0.0.1/push',
  'https://2130706433/push',
  'https://0177.0.0.1/push',
  'https://0.0.0.0/push',
  'https://10.1.2.3/push',
  'https://100.64.0.1/x',
  'https://100.127.255.255/x',
  'https://100.128.0.1/x',
  'https://100.63.0.1/x',
  'https://169.254.169.254/latest/meta-data/',
  'https://172.16.0.1/x',
  'https://172.31.0.1/x',
  'https://172.32.0.1/x',
  'https://192.168.1.10/push',
  'https://8.8.8.8/x',
  'https://[::1]/push',
  'https://[fe80::1]/x',
  'https://[fd00::1]/x',
  'https://[::ffff:127.0.0.1]/x',
  'https://[::1/x',
  'https://[fcm.googleapis.com]/x',
  'https://push.example.com/abc',
  'not-a-url',
  'https://',
  'https:///x',
  '//fcm.googleapis.com/x',
  'fcm.googleapis.com/x',
  'https://fcm.googleapis.com',
  'https://fcm.googleapis.com?x',
  'https://fcm.googleapis.com/' + 'a'.repeat(3000),
  'https://fcm googleapis.com/x',
  'https://fcm.googleapis.com\u2028/x',
  'https://fcm.googleapis.com%00/x',
  'https://%66cm.googleapis.com/x',
  'https://fcm.googleapis.com\\@evil.example/x',
  '',
  ' ',
];
for (const e of endpoints) add('isAllowedPushEndpoint', e);
for (const v of [null, 0, 1, true, false, [], {}, ['https://fcm.googleapis.com/x'], { href: 'https://fcm.googleapis.com/x' }]) {
  add('isAllowedPushEndpoint', v);
}

// ---------- shared fixtures ----------
const NOW = Date.UTC(2026, 11, 22, 18, 5, 0); // 2026-12-22T18:05:00Z
const MIN = 60_000;
const PUB = 'B' + 'Abc-_9'.repeat(14) + 'Az'; // 87 base64url chars = 65 bytes
const PRIV = 'q' + 'Zx-_8'.repeat(8) + 'Ab'; // 43 chars = 32 bytes
const VAPID = { VAPID_PUBLIC_KEY: PUB, VAPID_PRIVATE_KEY: PRIV };
const SMTP = { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'mailer', SMTP_PASSWORD: 'secret' };
const FCM = 'https://fcm.googleapis.com/fcm/send/dev1';
const MOZ = 'https://updates.push.services.mozilla.com/wpush/v2/dev2';
const APPLE = 'https://web.push.apple.com/dev3';
const WNS = 'https://wns2-db5.notify.windows.com/w/?token=dev4';
const EVIL = 'https://169.254.169.254/latest/meta-data/';

const user = (id, email = `${id}@example.test`, timezone = 'Asia/Tashkent') => ({ id, email, timezone });
let n = 0;
const rem = (over = {}) => ({
  id: over.id ?? `r${++n}`,
  userId: 'u1',
  title: 'Stand up',
  remindAt: NOW - MIN,
  channel: 'BROWSER',
  status: 'SCHEDULED',
  retryCount: 0,
  updatedAt: NOW - 30 * MIN,
  ...over,
});
const sub = (id, endpoint, userId = 'u1') => ({ id, userId, endpoint, p256dh: `p256-${id}`, auth: `auth-${id}` });
const run = (over) => sc('processDueRemindersOnce', { now: NOW, users: [user('u1')], reminders: [], ...over });

// ---------- processDueRemindersOnce ----------
run({});
run({ reminders: [rem()] });
run({ reminders: [rem({ remindAt: NOW })] });
run({ reminders: [rem({ remindAt: NOW + 1 })] });
run({ reminders: [rem({ remindAt: 0, updatedAt: 0 })], now: 0 });
run({ reminders: [rem({ status: 'SENT' }), rem({ status: 'FAILED' }), rem({ status: 'scheduled' }), rem({ status: '' })] });
// stale recovery: exactly 10 minutes is not stale, 10 minutes + 1 ms is
run({ reminders: [rem({ status: 'PROCESSING', updatedAt: NOW - 10 * MIN })] });
run({ reminders: [rem({ status: 'PROCESSING', updatedAt: NOW - 10 * MIN - 1 })] });
run({ reminders: [rem({ status: 'PROCESSING', updatedAt: NOW - 10 * MIN - 1, remindAt: NOW + MIN })] });
run({ reminders: [rem({ status: 'PROCESSING', updatedAt: 0 }), rem({ status: 'PROCESSING', updatedAt: NOW })] });
// channels and retries
for (const retryCount of [0, 1, 2, 3, 7, 100]) run({ reminders: [rem({ channel: 'TELEGRAM', retryCount })] });
run({ reminders: [rem({ channel: 'SMS' }), rem({ channel: 'browser' }), rem({ channel: '' })] });
run({ reminders: [rem({ channel: 'EMAIL' })] }); // SMTP not configured: logger line
run({ reminders: [rem({ channel: 'EMAIL' })], users: [user('u1', '')] }); // no email: no mail
run({ reminders: [rem({ channel: 'EMAIL', title: '<script>alert("x")</script> & "q"' })], env: SMTP });
run({ reminders: [rem({ channel: 'EMAIL', title: '' })], env: { ...SMTP, SMTP_USER: 'only-user', SMTP_PASSWORD: '' } });
run({ reminders: [rem({ channel: 'EMAIL', title: 'Line1\nLine2 ✓ 日本 😀' })], env: { ...SMTP, EMAIL_FROM: 'My Day <hi@myday.test>' } });
run({ reminders: [rem({ channel: 'EMAIL', lastError: 'old', sentAt: NOW - 99 * MIN, retryCount: 2 })], env: SMTP });
for (const tz of ['', 'UTC', 'America/New_York', 'Asia/Kolkata', 'Pacific/Chatham', 'asia/tashkent', 'Etc/GMT+12', 'EST', '+05:00', 'Mars/Olympus', 'Asia/Tashkent ']) {
  run({ reminders: [rem({ channel: 'EMAIL' })], users: [user('u1', 'tz@example.test', tz)], env: SMTP });
}
// mail failures: retry, FAILED, long error sliced to 500
run({ reminders: [rem({ channel: 'EMAIL' })], env: SMTP, faults: { mail: { 'u1@example.test': 'connect ECONNREFUSED 127.0.0.1:587' } } });
run({ reminders: [rem({ channel: 'EMAIL', retryCount: 2 })], env: SMTP, faults: { mail: { 'u1@example.test': 'Greeting never received' } } });
run({ reminders: [rem({ channel: 'EMAIL' })], env: SMTP, faults: { mail: { 'u1@example.test': 'x'.repeat(499) + 'yz' + 'w'.repeat(40) } } });
run({ reminders: [rem({ channel: 'EMAIL' })], env: SMTP, faults: { mail: { 'u1@example.test': '日本語'.repeat(200) } } });
run({ reminders: [rem({ channel: 'EMAIL' })], env: SMTP, faults: { mail: { 'u1@example.test': '' } } });
// transaction failure, claim lost
run({ reminders: [rem({ id: 'ra' }), rem({ id: 'rb', channel: 'EMAIL' })], env: SMTP, faults: { transaction: { ra: 'SQLITE_BUSY: database is locked', rb: 'boom' } } });
run({ reminders: [rem({ id: 'ra' }), rem({ id: 'rb' }), rem({ id: 'rc' })], faults: { claimLost: ['rb', 'nope'] } });
run({ reminders: [rem({ id: 'ra' })], faults: { claimLost: ['ra'] } });
// reminder deleted mid-delivery: the transaction and then the retry update fail, the poll rejects
run({ reminders: [rem({ id: 'ra' })], faults: { vanish: ['ra'] } });
run({ reminders: [rem({ id: 'ra' }), rem({ id: 'rb', channel: 'EMAIL' }), rem({ id: 'rc', channel: 'TELEGRAM' })], faults: { vanish: ['rb', 'rc', 'nope'] } });
run({ reminders: [rem({ id: 'ra' }), rem({ id: 'rb' })], faults: { vanish: ['ra', 'rb'], transaction: { ra: 'SQLITE_BUSY: database is locked' } } });
run({ reminders: [rem({ id: 'ra', remindAt: NOW + MIN }), rem({ id: 'rb' })], faults: { vanish: ['ra'], claimLost: ['rb'] } });
// ordering, ties, batch size
const tied = [rem({ id: 'z1', remindAt: NOW - 5 * MIN }), rem({ id: 'a2', remindAt: NOW - 9 * MIN }), rem({ id: 'm3', remindAt: NOW - 5 * MIN }), rem({ id: 'b4', remindAt: NOW - 1 })];
for (const batchSize of [1, 2, 3, 100, 1000]) run({ reminders: tied, batchSize });
run({ reminders: Array.from({ length: 40 }, (_, i) => rem({ id: `bulk-${String(i).padStart(2, '0')}`, remindAt: NOW - (i % 7) * MIN, channel: ['BROWSER', 'EMAIL', 'TELEGRAM'][i % 3], retryCount: i % 4 })), env: { ...SMTP, ...VAPID }, pushSubscriptions: [sub('s1', FCM)], batchSize: 25 });
// ids that sort differently by code unit / look like integers
run({ reminders: [rem({ id: '10' }), rem({ id: '9' }), rem({ id: 'Z' }), rem({ id: 'a' }), rem({ id: 'é' }), rem({ id: '😀' }), rem({ id: '\uffef' })] });
// push fan-out
run({ reminders: [rem()], env: VAPID });
run({ reminders: [rem()], env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', EVIL), sub('s3', APPLE), sub('s4', MOZ)], faults: { push: { [APPLE]: 410, [MOZ]: 404 } } });
run({ reminders: [rem()], env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', WNS)], faults: { push: { [FCM]: 500, [WNS]: null } } });
run({ reminders: [rem()], env: VAPID, pushSubscriptions: [sub('s1', EVIL), sub('s2', 'http://fcm.googleapis.com/x')] });
run({ reminders: [rem({ channel: 'EMAIL' })], env: { ...VAPID, ...SMTP }, pushSubscriptions: [sub('s1', FCM)] });
run({ reminders: [rem({ userId: 'u2' }), rem({ userId: 'u1' })], users: [user('u1'), user('u2')], env: VAPID, pushSubscriptions: [sub('s1', FCM, 'u1'), sub('s2', MOZ, 'u2')] });
run({ reminders: [rem({ id: 'p1' }), rem({ id: 'p2' })], env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', APPLE)] });
run({ reminders: [rem()], env: { ...VAPID, VAPID_SUBJECT: 'not a url' }, pushSubscriptions: [sub('s1', FCM)] });
run({ reminders: [rem()], env: { ...VAPID, VAPID_PUBLIC_KEY: PUB + '=' }, pushSubscriptions: [sub('s1', FCM)] });
run({ reminders: [rem()], env: { ...VAPID, VAPID_PRIVATE_KEY: PRIV.slice(1) }, pushSubscriptions: [sub('s1', FCM)] });
run({ reminders: [rem({ channel: 'TELEGRAM' }), rem({ channel: 'EMAIL' }), rem()], env: { ...VAPID, ...SMTP }, users: [user('u1', 'u1@example.test', 'Europe/London')], pushSubscriptions: [sub('s1', FCM)], faults: { push: { [FCM]: 410 } } });

// ---------- sendPushToUserOnce ----------
const push = (over) => sc('sendPushToUserOnce', { userId: 'u1', payload: { title: 'T', body: 'Reminder: T', url: '/today' }, ...over });
push({});
push({ env: { VAPID_PUBLIC_KEY: PUB } });
push({ env: { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: PRIV } });
push({ env: VAPID });
push({ env: VAPID, pushSubscriptions: [sub('s1', FCM, 'u2')] });
push({ env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', MOZ), sub('s3', APPLE), sub('s4', WNS)] });
push({ env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', EVIL)], faults: { push: { [FCM]: 410 } } });
push({ env: VAPID, pushSubscriptions: [sub('s1', FCM), sub('s2', MOZ)], faults: { push: { [FCM]: 404, [MOZ]: 429 } } });
push({ env: VAPID, pushSubscriptions: [sub('s1', FCM)], faults: { push: { [FCM]: null } } });
push({ env: VAPID, pushSubscriptions: [sub('s1', 'https://localhost/x'), sub('s2', 'https://[::1]/x')] });
const subjects = [
  { EMAIL_FROM: 'mailto:ops@myday.test' },
  { EMAIL_FROM: 'https://myday.test/contact' },
  { EMAIL_FROM: 'http://myday.test' },
  { EMAIL_FROM: 'httpx' },
  { EMAIL_FROM: '' },
  { EMAIL_FROM: 'My Day <hi@myday.test>' },
  { EMAIL_FROM: 'a b' },
  { VAPID_SUBJECT: 'https://myday.test' },
  { VAPID_SUBJECT: 'https://localhost/x' },
  { VAPID_SUBJECT: 'mailto:' },
  { VAPID_SUBJECT: 'http://myday.test' },
  { VAPID_SUBJECT: 'not a url' },
  { VAPID_SUBJECT: '', EMAIL_FROM: 'ops@myday.test' },
  { VAPID_SUBJECT: 'MAILTO:x@y' },
  { VAPID_SUBJECT: 'https://[::1' },
];
for (const extra of subjects) push({ env: { ...VAPID, ...extra }, pushSubscriptions: [sub('s1', FCM)] });
for (const [pub, priv] of [
  [PUB.slice(0, 86), PRIV],
  [PUB + 'A', PRIV],
  [PUB.slice(0, 85) + '+/', PRIV],
  [PUB.slice(0, 86) + '=', PRIV],
  [PUB, PRIV.slice(0, 42)],
  [PUB, PRIV + 'AA'],
  [PUB, PRIV.slice(0, 42) + '.'],
  [PUB, PRIV.slice(0, 41) + '=='],
  [PUB.slice(0, 85), PRIV.slice(0, 42)],
  ['x', 'y'],
]) {
  push({ env: { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv }, pushSubscriptions: [sub('s1', FCM)] });
}

// ---------- sendReminderEmailOnce ----------
const email = (over) => sc('sendReminderEmailOnce', { email: 'a@example.test', title: 'Dentist', remindAt: NOW, timezone: 'Asia/Tashkent', env: SMTP, ...over });
email({ env: {} });
email({});
email({ title: '<b>bold</b> & "quoted"' });
for (const port of ['465', '25', '', 'abc', ' 587 ', '0x1d1', '1e3', '-0', 'Infinity', '465.0', '0b111010001', '\u00a0465\u2003', '1_000']) {
  email({ env: { ...SMTP, SMTP_PORT: port } });
}
email({ env: { SMTP_HOST: 'smtp.example.test' } });
email({ env: { ...SMTP, SMTP_HOST: '' } });
email({ env: { ...SMTP, EMAIL_FROM: '' } });
email({ faults: { mail: { 'a@example.test': 'Invalid login: 535 Authentication failed' } } });
const instants = [
  Date.UTC(2026, 0, 1, 0, 0),
  Date.UTC(2026, 11, 31, 23, 59, 59, 999),
  Date.UTC(2026, 2, 8, 6, 59), // New York: just before spring forward
  Date.UTC(2026, 2, 8, 7, 0),
  Date.UTC(2026, 10, 1, 5, 30), // New York: fall back fold
  Date.UTC(2026, 10, 1, 6, 30),
  Date.UTC(2026, 2, 29, 0, 59), // London
  Date.UTC(2026, 2, 29, 1, 0),
  Date.UTC(2026, 6, 4, 12, 0),
  Date.UTC(2026, 6, 4, 0, 0),
  0,
  Date.UTC(2000, 1, 29, 11, 59),
  Date.UTC(2099, 11, 31, 23, 59),
  4_102_444_800_000,
  NOW + 12_345,
];
const zones = [
  'Asia/Tashkent', 'UTC', 'Etc/UTC', 'GMT', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin',
  'Europe/Moscow', 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Tokyo', 'Australia/Sydney', 'Australia/Lord_Howe',
  'Pacific/Chatham', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/St_Johns', 'America/Sao_Paulo',
  'Africa/Casablanca', 'Asia/Tehran', 'Etc/GMT-14', 'Etc/GMT+12', 'EST5EDT', 'US/Eastern', 'asia/TOKYO', '+05:30',
  '-03:00', '+0545', '+14', 'Z', 'utc', '', 'Asia/Tashkent ', 'Not/AZone', 'America/Argentina/Buenos_Aires',
];
for (const timezone of zones) for (const remindAt of instants.slice(0, 4)) email({ timezone, remindAt });
for (const timezone of ['America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Tashkent']) {
  for (const remindAt of instants) email({ timezone, remindAt });
}

// ---------- invalid scenarios ----------
for (const bad of [
  '', 'null', '[]', '"x"', '1', '{', '{"now":1}', `{"now":${NOW},"users":[],"reminders":[],"extra":1}`,
  `{"now":-1,"users":[],"reminders":[]}`, `{"now":4102444800001,"users":[],"reminders":[]}`, `{"now":1.5,"users":[],"reminders":[]}`,
  `{"now":1e400,"users":[],"reminders":[]}`, `{"now":"${NOW}","users":[],"reminders":[]}`, `{"now":${NOW}.0,"users":[],"reminders":[]}`,
  `{"now":-0,"users":[],"reminders":[]}`, `{"now":1e3,"users":[],"reminders":[]}`, `{"now":${NOW},"users":{},"reminders":[]}`,
  `{"now":${NOW},"users":[],"reminders":[],"batchSize":0}`, `{"now":${NOW},"users":[],"reminders":[],"batchSize":1001}`,
  `{"now":${NOW},"users":[],"reminders":[],"env":{"PATH":"x"}}`, `{"now":${NOW},"users":[],"reminders":[],"env":{"SMTP_HOST":1}}`,
  `{"now":${NOW},"users":[{"id":"u","email":"\\ud800","timezone":"UTC"}],"reminders":[]}`,
  `{"now":${NOW},"users":[{"id":"u","email":"e","timezone":"UTC"},{"id":"u","email":"f","timezone":"UTC"}],"reminders":[]}`,
  `{"now":${NOW},"users":[{"id":"u","email":"e","timezone":"UTC"},{"id":"v","email":"e","timezone":"UTC"}],"reminders":[]}`,
  `{"now":${NOW},"users":[],"reminders":[],"faults":{"push":{"x":99}}}`, `{"now":${NOW},"users":[],"reminders":[],"faults":{"nope":1}}`,
  `{"now":${NOW},"users":[],"reminders":[],"faults":{"claimLost":"x"}}`, `{"now":${NOW},"users":[],"reminders":[],"faults":{"vanish":[1]}}`, `{"__proto__":1,"now":${NOW},"users":[],"reminders":[]}`,
  `{"now":${NOW},"now":${NOW},"users":[],"reminders":[]}`, `{"now":${NOW},"users":[],"reminders":[]} `, ` \t\n{"now":${NOW},"users":[],"reminders":[]}`,
  `\ufeff{"now":${NOW},"users":[],"reminders":[]}`,
]) {
  add('processDueRemindersOnce', bad);
}
run({ reminders: [rem({ userId: 'ghost' })] });
run({ reminders: [rem({ id: 'd' }), rem({ id: 'd' })] });
run({ reminders: [rem({ retryCount: -1 })] });
run({ reminders: [rem({ retryCount: 101 })] });
run({ reminders: [rem({ lastError: 5 })] });
run({ reminders: [rem({ sentAt: null, lastError: null })] });
run({ pushSubscriptions: [sub('s', FCM, 'ghost')] });
run({ pushSubscriptions: [sub('s', FCM), sub('t', FCM)] });
push({ payload: { title: 'T', body: 'B' } });
push({ pushSubscriptions: [sub('s', FCM), sub('s', MOZ)] });
push({ faults: { mail: {} } });
push({ faults: { vanish: [] } });
add('sendPushToUserOnce', '{}');
email({ remindAt: -1 });
email({ timezone: 5 });
email({ faults: { push: {} } });
add('sendReminderEmailOnce', 'nope');

writeFileSync(new URL('./edge.jsonl', import.meta.url), lines.join('\n') + '\n');
console.log(`${lines.length} inputs`);
