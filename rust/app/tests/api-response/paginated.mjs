// Records `JSON.stringify(paginated(...))` from the original `apps/api/src/common/api-response.ts`
// into `paginated.json`, which `rust/app/src/units/api_response.rs` replays.
// Run: node rust/app/tests/api-response/paginated.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { paginated } from '../../../../apps/api/src/common/api-response.ts';

const source = readFileSync(new URL('../../../../apps/api/src/common/api-response.ts', import.meta.url), 'utf8');
const sourceSha1 = createHash('sha1').update(source.replaceAll('\r\n', '\n')).digest('hex');
const lists = [[], ['a', 'b'], [{ id: 'x', title: 'é "q"', done: false, due: null, n: 1.5 }]];
const cases = [];
for (const pageSize of [1, 2, 3, 7, 20, 99, 100]) {
  for (const totalItems of [0, 1, 2, 19, 20, 21, 100, 101, 2147483647]) {
    for (const page of [1, 2, 9007199254740991, 9007199254740992, 1e16, 123456789012345678, 9223372036854775807]) {
      const items = lists[cases.length % lists.length];
      const json = JSON.stringify(paginated(items, page, pageSize, totalItems));
      cases.push({ items, page, pageSize, totalItems, json });
    }
  }
}
writeFileSync(fileURLToPath(new URL('./paginated.json', import.meta.url)), `${JSON.stringify({ sourceSha1, cases }, null, 1)}\n`);
console.log(`wrote ${cases.length} cases`);
