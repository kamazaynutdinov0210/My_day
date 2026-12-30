import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const POLL_INTERVAL_MS = 60_000;

async function cleanupExpired() {
  try {
    const now = new Date();
    const result = await prisma.notification.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    if (result.count > 0) console.log(`[notifications-worker] Removed ${result.count} expired notifications`);
  } catch (err) {
    // A transient DB outage (P1001/P2024) must not crash the worker — and,
    // via turbo, the whole dev stack. Log and retry on the next poll.
    console.error('[notifications-worker] Cleanup failed', err instanceof Error ? err.message : err);
  }
}

async function main() {
  console.log('[notifications-worker] Starting');
  await cleanupExpired();
  setInterval(() => { void cleanupExpired(); }, POLL_INTERVAL_MS);
}

void main();
process.on('SIGTERM', async () => { await prisma.$disconnect(); process.exit(0); });