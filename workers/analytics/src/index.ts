import { PrismaClient } from '@prisma/client';

function tzOffsetMs(instantMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instantMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const wallAsUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

function startOfZonedDay(year: number, month: number, day: number, tz: string): number {
  const wall = Date.UTC(year, month - 1, day);
  const first = wall - tzOffsetMs(wall, tz);
  return wall - tzOffsetMs(first, tz);
}

function zonedDayRange(tz: string, now = new Date()): { from: string; to: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = g('year');
  const month = g('month');
  const day = g('day');
  const start = startOfZonedDay(year, month, day, tz);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = startOfZonedDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz);
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

const prisma = new PrismaClient();
const POLL_INTERVAL_MS = 24 * 60 * 60 * 1000;

async function snapshot() {
  try {
    const now = new Date();

    const users = await prisma.user.findMany({ select: { id: true, timezone: true } });
    for (const user of users) {
      const tz = user.timezone || 'Asia/Tashkent';
      const { from, to } = zonedDayRange(tz, now);
      const start = new Date(from);
      const end = new Date(to);

      const [completed, overdue, total, habitsCompleted] = await Promise.all([
        prisma.task.count({ where: { userId: user.id, status: 'COMPLETED', completedAt: { gte: start, lt: end } } }),
        prisma.task.count({ where: { userId: user.id, status: { not: 'COMPLETED' }, dueDate: { lt: now } } }),
        prisma.task.count({ where: { userId: user.id } }),
        prisma.habitLog.count({ where: { userId: user.id, status: 'COMPLETED', date: { gte: start, lt: end } } }),
      ]);
      const completionRate = total > 0 ? completed / total : 0;

      await prisma.analyticsSnapshot.upsert({
        where: { userId_period_periodStart: { userId: user.id, period: 'DAY', periodStart: start } },
        create: {
          userId: user.id,
          period: 'DAY',
          periodStart: start,
          periodEnd: end,
          tasksCompleted: completed,
          tasksOverdue: overdue,
          completionRate,
          scheduledMinutes: 0,
          actualMinutes: 0,
          meetingMinutes: 0,
          focusMinutes: 0,
          habitsCompleted,
        },
        update: {
          tasksCompleted: completed,
          tasksOverdue: overdue,
          completionRate,
          habitsCompleted,
        },
      });
    }
    console.log(`[analytics-worker] Snapshotted ${users.length} users`);
  } catch (err) {
    // A transient DB outage (P1001/P2024) must not crash the worker — and,
    // via turbo, the whole dev stack. Log and retry on the next poll.
    console.error('[analytics-worker] Snapshot failed', err instanceof Error ? err.message : err);
  }
}

async function main() {
  console.log('[analytics-worker] Starting');
  await snapshot();
  setInterval(() => { void snapshot(); }, POLL_INTERVAL_MS);
}

void main();
process.on('SIGTERM', async () => { await prisma.$disconnect(); process.exit(0); });
