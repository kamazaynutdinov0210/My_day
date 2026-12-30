// Golden trace for `rust/app/src/units/analytics.rs` (ADR-013, ADR-029).
//
// For seeded random scenarios, copies `rust/fixtures/data/myday.db`, applies the scenario's setup
// SQL, runs the real `workers/analytics/src/index.ts` (unchanged; see `worker-preload.cjs`) once or
// twice with a frozen clock, and records the `analytics_snapshots` table after each run.
//
// Needs the bundled desktop API (its SQLite Prisma client):
//   apps/desktop/dist-new-portable/win-unpacked/resources/server/api
// Regenerate (from the repo root):  node rust/app/tests/analytics/trace.mjs
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const api = join(root, 'apps/desktop/dist-new-portable/win-unpacked/resources/server/api');
const requireApi = createRequire(join(api, 'package.json'));
const { PrismaClient } = requireApi('@prisma/client');
const prismaVersion = requireApi('@prisma/client/package.json').version;
const fixture = join(root, 'rust/fixtures/data/myday.db');
const preload = fileURLToPath(new URL('./worker-preload.cjs', import.meta.url));
const tsx = pathToFileURL(join(root, 'node_modules/tsx/dist/loader.mjs')).href;
const worker = join(root, 'workers/analytics/src/index.ts');

let seed = 0xa11a1;
function rand() {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const int = (n) => Math.floor(rand() * n);

const USERS = [1, 2, 3, 4].map((n) => `clh00000000000000000000${n}`);
const HABITS = ['clh000000000000000000501', 'clh000000000000000000502'];
// No America/Havana: its Nov 2026-Mar 2027 rules differ between Node's ICU and tzdata 2026f
// (accepted known diff of rust/time-rs).
const ZONES = [
  'UTC', 'Asia/Tashkent', 'America/New_York', 'Europe/London', 'Australia/Lord_Howe',
  'Pacific/Chatham', 'Asia/Kathmandu', 'America/St_Johns', 'Asia/Kolkata', 'Pacific/Kiritimati',
  'Pacific/Pago_Pago', 'Europe/Berlin', 'America/Los_Angeles', 'utc', 'Etc/GMT+12', '',
];
const QUARTER_HOUR = 900_000;

// Day bounds for picking boundary instants only (same algorithm as time.ts zonedDayRange); the
// recorded results come from the real worker.
function parts(ms, tz, time) {
  const opts = { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" };
  if (time) Object.assign(opts, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = new Intl.DateTimeFormat("en-CA", opts).formatToParts(new Date(ms));
  return (t) => Number(p.find((x) => x.type === t)?.value);
}
function offset(ms, tz) {
  const g = parts(ms, tz, true);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(ms / 1000) * 1000;
}
function midnight(y, m, d, tz) {
  const wall = Date.UTC(y, m - 1, d);
  return wall - offset(wall - offset(wall, tz), tz);
}
function dayBounds(tz, now) {
  try {
    const g = parts(now, tz, false);
    const next = new Date(Date.UTC(g("year"), g("month") - 1, g("day") + 1));
    return [midnight(g("year"), g("month"), g("day"), tz),
      midnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz)];
  } catch {
    return [];
  }
}

let specials = [];
function instant(base) {
  // Often an exact boundary (now, a local midnight) +-1 ms; else a quarter-hour step from base
  // (local midnights fall on UTC quarter hours).
  if (specials.length && rand() < 0.45) return pick(specials) + pick([0, 0, -1, 1]);
  return base + (int(13 * 96) - 6 * 96) * QUARTER_HOUR + pick([0, 0, 0, -1, 1]);
}
function dateSql(base) {
  const r = rand();
  if (r < 0.2) return 'NULL';
  if (r < 0.25) return `'${new Date(instant(base)).toISOString()}'`; // TEXT date, not Prisma's format
  return String(instant(base));
}
const quote = (s) => `'${s.replaceAll("'", "''")}'`;

function scenario(s) {
  let now = 1_704_067_200_000 + int(4 * 365 * 86_400_000); // 2024-01-01 .. 2027-12-31
  if (rand() < 0.4) now = Math.floor(now / QUARTER_HOUR) * QUARTER_HOUR + pick([0, -1, 1]);
  const base = Math.floor(now / QUARTER_HOUR) * QUARTER_HOUR;
  const setup = [];
  const runs = [now];
  if (rand() < 0.5) runs.push(now + pick([0, 1, 3_600_000, 5 * 3_600_000, 86_400_000]));
  const zones = USERS.map(() => pick(ZONES));
  specials = runs.flatMap((t) => [t, ...zones.flatMap((z) => dayBounds(z || "Asia/Tashkent", t))]);
  for (const [i, id] of USERS.entries()) setup.push(`UPDATE users SET timezone = ${quote(zones[i])} WHERE id = '${id}'`);
  if (rand() < 0.06) {
    setup.push(`UPDATE users SET timezone = 'Mars/Olympus' WHERE id = '${pick(USERS)}'`);
  }
  for (let i = 0, n = int(14); i < n; i += 1) {
    const status = pick(['TODO', 'IN_PROGRESS', 'COMPLETED', 'COMPLETED', 'CANCELLED']);
    setup.push(
      `INSERT INTO tasks (id, userId, title, status, dueDate, completedAt, updatedAt) VALUES ` +
        `('s${s}t${i}', '${pick(USERS)}', 't', '${status}', ${dateSql(base)}, ${dateSql(base)}, 0)`,
    );
  }
  for (let i = 0, n = int(7); i < n; i += 1) {
    const status = pick(['COMPLETED', 'COMPLETED', 'SKIPPED', 'MISSED']);
    setup.push(
      `INSERT INTO habit_logs (id, habitId, userId, date, status) VALUES ` +
        `('s${s}h${i}', '${pick(HABITS)}', '${pick(USERS)}', ${instant(base)}, '${status}')`,
    );
  }
  if (rand() < 0.3) {
    setup.push(
      `INSERT INTO analytics_snapshots (id, userId, period, periodStart, periodEnd, tasksCompleted, ` +
        `tasksOverdue, completionRate, scheduledMinutes, actualMinutes, meetingMinutes, focusMinutes, ` +
        `habitsCompleted, computedAt) VALUES ('pre${s}', '${pick(USERS)}', 'DAY', ${base - 86_400_000 * 3}, ` +
        `${base - 86_400_000 * 2}, 9, 9, 0.5, 1, 2, 3, 4, 9, 1)`,
    );
  }
  const between = [];
  if (runs.length === 2 && rand() < 0.6) {
    between.push(
      `INSERT INTO tasks (id, userId, title, status, dueDate, completedAt, updatedAt) VALUES ` +
        `('s${s}late', '${pick(USERS)}', 't', 'COMPLETED', NULL, ${runs[1]}, 0)`,
    );
  }
  return { now, setup, runs, between };
}

const ROWS = `SELECT id, userId, period, periodStart, typeof(periodStart) AS startType, periodEnd,
  tasksCompleted, tasksOverdue, completionRate, scheduledMinutes, actualMinutes, meetingMinutes,
  focusMinutes, habitsCompleted, computedAt, typeof(computedAt) AS computedType
  FROM analytics_snapshots ORDER BY userId, period, periodStart`;
const plain = (rows) =>
  JSON.parse(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)));

const scenarios = [];
const dir = mkdtempSync(join(tmpdir(), 'analytics-trace-'));
try {
  for (let s = 0; s < 60; s += 1) {
    const { setup, runs, between } = scenario(s);
    const db = join(dir, `s${s}.db`);
    copyFileSync(fixture, db);
    const url = `file:${db}`;
    const prisma = new PrismaClient({ datasources: { db: { url } } });
    for (const sql of setup) await prisma.$executeRawUnsafe(sql);
    const results = [];
    let before = [];
    for (const [r, now] of runs.entries()) {
      if (r === 1) for (const sql of between) await prisma.$executeRawUnsafe(sql);
      const run = spawnSync(
        process.execPath,
        ['--require', preload, '--import', tsx, worker],
        {
          cwd: join(root, 'workers/analytics'),
          env: { ...process.env, DATABASE_URL: url, FAKE_NOW: String(now), ANALYTICS_TRACE_API: api },
          encoding: 'utf8',
        },
      );
      const out = `${run.stdout}${run.stderr}`;
      const done = /\[analytics-worker\] Snapshotted (\d+) users/.exec(out);
      const failed = out.includes('[analytics-worker] Snapshot failed');
      if (run.status !== 0 || (!done && !failed)) throw new Error(`scenario ${s} run ${r}:\n${out}`);
      const rows = plain(await prisma.$queryRawUnsafe(ROWS)).map((row) => {
        const old = before.find(
          (b) => b.userId === row.userId && b.period === row.period && b.periodStart === row.periodStart,
        );
        const fixed = row.id.startsWith('pre');
        if (!fixed && !/^c[a-z0-9]{24}$/.test(row.id)) throw new Error(`id ${row.id}`);
        const kept = old && old.id === row.id && old.computedAt === row.computedAt ? 'kept' : 'new';
        return { ...row, id: fixed ? row.id : kept, computedAt: fixed ? row.computedAt : kept };
      });
      before = plain(await prisma.$queryRawUnsafe(ROWS));
      results.push({ now, snapshotted: done ? Number(done[1]) : null, rows });
    }
    await prisma.$disconnect();
    scenarios.push({ setup, between, runs: results });
    process.stdout.write('.');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const file = fileURLToPath(new URL('./trace.json', import.meta.url));
writeFileSync(
  file,
  `{"prisma":"${prismaVersion}","scenarios":[\n${scenarios.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`,
);
console.log(`\nwrote ${scenarios.length} scenarios (Prisma ${prismaVersion}) to ${file}`);
