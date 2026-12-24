// Edge inputs for `apps/api/src/common/cookies.ts`; writes `edge.jsonl` next to this file.
// Generated inputs never use the real cookie names, so these cases carry the reading rules.
// JS-only values use the bridge markers. Run: node rust/cookies-rs/inputs/gen-edge.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const U = { $undefined: true };
const values = [
  'tok', '', ' ', '0', 'false', 'é😀', 'a=b; c', '\u0000', { $utf16: [0x61, 0xd800] }, U, null, true, false, 0, 1,
  { $num: 'NaN' }, { $bigint: '5' }, [], ['tok'], {}, { a: 'tok' }, { $date: '2024-01-01T00:00:00.000Z' },
  { $regexp: { source: 'a', flags: '' } }, { $map: [] }, { $bytes: [97] },
];
const readers = [
  ['readSessionCookie', '__Host-my_day_session', 'my_day_session'],
  ['readCsrfCookie', '__Host-my_day_csrf', 'my_day_csrf'],
];
const cases = [];
for (const [fn, host, plain] of readers) {
  const add = (...args) => cases.push({ fn, args });
  for (const v of values) {
    add({ cookies: { [host]: v } });
    add({ cookies: { [plain]: v } });
    for (const other of ['other', '', null]) {
      add({ cookies: { [plain]: other, [host]: v } });
      add({ cookies: { [host]: other, [plain]: v } });
    }
    add({ cookies: v });
    add(v);
  }
  add();
  // Each reader ignores the other's cookies, other spellings and names outside `cookies`.
  for (const [, h, p] of readers) add({ cookies: { [h]: 'h', [p]: 'p' } });
  for (const name of [plain.toUpperCase(), `__host-${plain}`, `__Secure-${plain}`, ` ${plain}`, `${plain} `]) {
    add({ cookies: { [name]: 'tok' } });
  }
  add({ [host]: 'tok', [plain]: 'tok' });
  add({ Cookies: { [host]: 'tok' }, headers: { cookie: `${plain}=tok` } });
}
for (const fn of ['sessionCookieName', 'csrfCookieName']) for (const b of [true, false]) cases.push({ fn, args: [b] });

writeFileSync(fileURLToPath(new URL('./edge.jsonl', import.meta.url)), `${cases.map((c) => JSON.stringify(c)).join('\n')}\n`);
console.log(`wrote ${cases.length} cases`);
