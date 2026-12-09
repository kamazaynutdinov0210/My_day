/**
 * prisma/seed.ts
 *
 * LOCAL DEVELOPMENT SEED ONLY.
 *
 * This script is explicitly separated from production data (§37 "No fake data").
 * It must never run against a production DATABASE_URL. It exists only so
 * Backend/Frontend AI have deterministic local data to build against.
 *
 * Ownership: Architect AI creates this stub; Backend AI extends it once
 * Prisma Client models are consumed by apps/api services.
 *
 * Run with: pnpm db:seed
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run prisma/seed.ts with NODE_ENV=production. " +
        "Seed data must never be written to a production database."
    );
  }

  const integrationCatalog = [
    { provider: "GOOGLE", displayName: "Google Calendar & Gmail" },
    { provider: "MICROSOFT", displayName: "Microsoft Outlook" },
    { provider: "TELEGRAM", displayName: "Telegram" },
    { provider: "SLACK", displayName: "Slack" },
    { provider: "DISCORD", displayName: "Discord" },
    { provider: "GITHUB", displayName: "GitHub" },
    { provider: "NOTION", displayName: "Notion" },
    { provider: "GOOGLE_DRIVE", displayName: "Google Drive" },
    { provider: "AI_OPENAI", displayName: "OpenAI" },
    { provider: "AI_ANTHROPIC", displayName: "Anthropic" },
    { provider: "AI_GOOGLE", displayName: "Google AI" },
    { provider: "AI_OPENAI_COMPATIBLE", displayName: "OpenAI-compatible" },
    { provider: "AI_LOCAL", displayName: "Local model" },
  ] as const;

  for (const entry of integrationCatalog) {
    await prisma.integration.upsert({
      where: { provider: entry.provider },
      update: { displayName: entry.displayName },
      create: { provider: entry.provider, displayName: entry.displayName },
    });
  }

  // NOTE: no fake User/Task/Project/AnalyticsSnapshot rows are created here.
  // Per-user demo data (if desired) must be added explicitly by Backend AI
  // as an opt-in seed flag, never as default seed behavior, to avoid the
  // "fake analytics" / "hardcoded counters" trap described in §37.

  // ── Opt-in habits demo data ─────────────────────────────────────────────
  // Set SEED_HABITS_USER_ID to a local user's id to create the 8 starter
  // habits plus ~30 days of sample logs for that user. Never set in prod.
  const habitsUserId = process.env.SEED_HABITS_USER_ID;
  if (habitsUserId) {
    const starters = [
      { name: "Wake up 06:00", icon: "☀", color: "#f59e0b", reminderTime: "06:00" },
      { name: "Meditation", icon: "✿", color: "#06b6d4", reminderTime: "07:00" },
      { name: "Gym", icon: "●", color: "#ef4444", reminderTime: "08:00" },
      { name: "Cold shower", icon: "◆", color: "#3b82f6", reminderTime: null },
      { name: "Deep work", icon: "▲", color: "#8b5cf6", reminderTime: "09:00" },
      { name: "Read 10 pages", icon: "✓", color: "#22c55e", reminderTime: "21:00" },
      { name: "Learn a skill", icon: "star", color: "#ec4899", reminderTime: "20:00" },
      { name: "Sleep before 23:00", icon: "♥", color: "#14b8a6", reminderTime: "22:30" },
    ];
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    for (let i = 0; i < starters.length; i += 1) {
      const s = starters[i]!;
      const existing = await prisma.habit.findFirst({ where: { userId: habitsUserId, name: s.name } });
      const habit =
        existing ??
        (await prisma.habit.create({
          data: {
            userId: habitsUserId,
            name: s.name,
            icon: s.icon,
            color: s.color,
            scheduleDays: [0, 1, 2, 3, 4, 5, 6],
            reminderTime: s.reminderTime,
            position: i,
            startDate: new Date(today.getTime() - 30 * 86_400_000),
          },
        }));
      // ~30 days of logs: deterministic pattern (miss every 5th day, skip every 11th).
      for (let d = 1; d <= 30; d += 1) {
        const date = new Date(today.getTime() - d * 86_400_000);
        const status = d % 11 === 0 ? "SKIPPED" : d % 5 === 0 ? null : "COMPLETED";
        if (!status) continue;
        await prisma.habitLog.upsert({
          where: { habitId_date: { habitId: habit.id, date } },
          create: { habitId: habit.id, userId: habitsUserId, date, status, completedAt: status === "COMPLETED" ? date : null },
          update: { status, completedAt: status === "COMPLETED" ? date : null },
        });
      }
    }
    console.log(`[seed] Habit starters + 30d logs created for user ${habitsUserId}`);
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
