// Records `isSudoFresh` from the original `apps/api/src/common/sudo.ts` into `sudo.json`, which
// `rust/app/src/units/sudo.rs` replays. Rows are [sudoVerifiedAt ms or null, now ms, result].
// Callers only pass a `Date`, null or undefined (Prisma's `DateTime?`), so no date strings here.
// Run: node rust/app/tests/sudo/sudo.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SUDO_FRESH_MS, isSudoFresh } from '../../../../apps/api/src/common/sudo.ts';

const source = readFileSync(new URL('../../../../apps/api/src/common/sudo.ts', import.meta.url), 'utf8');
const sourceSha1 = createHash('sha1').update(source.replaceAll('\r\n', '\n')).digest('hex');
const nows = [0, 1, SUDO_FRESH_MS, 1700000000123, Date.UTC(2026, 11, 23), 8.64e15, -8.64e15, -1];
const ages = [0, 1, 999, 1000, 60000, SUDO_FRESH_MS - 1, SUDO_FRESH_MS, SUDO_FRESH_MS + 1, 3600000, 86400000];
const rows = [];
const add = (at, now) => {
  const nowDate = new Date(now);
  const result = isSudoFresh(at === null ? null : new Date(at), nowDate);
  if (at === null && isSudoFresh(undefined, nowDate) !== result) throw new Error('undefined differs from null');
  rows.push([at, now, result]);
};
for (const now of nows) {
  add(null, now);
  for (const age of ages) {
    for (const at of [now - age, now + age]) if (Math.abs(at) <= 8.64e15) add(at, now);
  }
}
add(0, 8.64e15);
add(-8.64e15, 8.64e15);
add(8.64e15, -8.64e15);
let seed = 42;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < 500; i++) {
  const now = 1700000000000 + Math.floor(random() * 1e11);
  add(now - Math.floor((random() * 3 - 1) * SUDO_FRESH_MS), now);
}
writeFileSync(
  fileURLToPath(new URL('./sudo.json', import.meta.url)),
  `${JSON.stringify({ sourceSha1, freshMs: SUDO_FRESH_MS, rows })}\n`,
);
console.log(`wrote ${rows.length} rows, ${rows.filter((r) => r[2]).length} fresh`);
