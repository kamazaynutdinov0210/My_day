// Golden trace for `rust/app/src/units/throttler.rs` (ADR-027).
//
// Runs the real `@nestjs/throttler` `ThrottlerStorageService` (the store the desktop API uses
// when `prisma.isSqlite`) with a fake `Date.now`, over seeded random sequences of `increment`
// and `evictIdleRecords` calls, and writes every input and result to `trace.json`.
//
// Regenerate (from the repo root):  node rust/app/tests/throttler/trace.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../../../apps/api/package.json', import.meta.url));
const { ThrottlerStorageService } = require('@nestjs/throttler');
const version = require('@nestjs/throttler/package.json').version;

let seed = 0x5eed2024;
function rand() {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

const realNow = Date.now;
let clock = 0;
Date.now = () => clock;

const KEYS = ['k0', 'k1', 'k2'];
const NAMES = ['default', 'account'];
const TTLS = [0, 1, 999, 1000, 1500, 60_000, 900_000];
const LIMITS = [0, 1, 2, 3, 5];
const STEPS = [0, 0, 1, 499, 500, 999, 1000, 1001, 1500, 2000, 60_000, 900_000];

const sequences = [];
for (let s = 0; s < 150; s += 1) {
  const store = new ThrottlerStorageService();
  clock = 1_700_000_000_000 + Math.floor(rand() * 1_000_000);
  const settings = new Map();
  const ops = [];
  for (let i = 0; i < 40; i += 1) {
    clock += rand() < 0.15 ? Math.floor(rand() * 3000) : pick(STEPS);
    if (rand() < 0.08) {
      store.evictIdleRecords(clock);
      ops.push({ op: 'evict', now: clock, keys: [...store.storage.keys()].sort() });
      continue;
    }
    const key = pick(KEYS);
    const name = pick(NAMES);
    const id = `${key}/${name}`;
    if (!settings.has(id) || rand() < 0.1) {
      const ttl = pick(TTLS);
      settings.set(id, {
        ttl,
        limit: pick(LIMITS),
        block: pick([0, -1, ttl, 500, 2000, 120_000]),
      });
    }
    const { ttl, limit, block } = settings.get(id);
    const out = await store.increment(key, ttl, limit, block, name);
    ops.push({ op: 'inc', now: clock, key, name, ttl, limit, block, out });
  }
  store.onApplicationShutdown();
  sequences.push(ops);
}
Date.now = realNow;

const file = fileURLToPath(new URL('./trace.json', import.meta.url));
writeFileSync(
  file,
  `{"throttler":"${version}","sequences":[\n${sequences
    .map((ops) => `[${ops.map((op) => JSON.stringify(op)).join(',\n')}]`)
    .join(',\n')}\n]}\n`,
);
console.log(`wrote ${sequences.length} sequences (@nestjs/throttler ${version}) to ${file}`);
