import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const POLL_INTERVAL_MS = 5 * 60 * 1000;

/**
 * External provider sync is not implemented yet. Until a real OAuth flow and
 * provider adapters exist, this worker must not fabricate progress: touching
 * `lastSyncedAt` would make the UI claim data was synced when nothing was.
 */
async function sync() {
  if (process.env.FEATURE_INTEGRATIONS !== 'true') {
    return;
  }
  console.warn('[sync-worker] FEATURE_INTEGRATIONS is enabled but no provider adapters are implemented; skipping');
}

async function main() {
  console.log('[sync-worker] Starting (integrations disabled)');
  await sync();
  setInterval(() => { void sync(); }, POLL_INTERVAL_MS);
}

void main();
process.on('SIGTERM', async () => { await prisma.$disconnect(); process.exit(0); });
