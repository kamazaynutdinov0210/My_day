#!/usr/bin/env node
/* Fixture seeder for recording the ORIGINAL app's HTTP behavior (reference only).
 * Usage: node rust/fixtures/seed.cjs <path-to-fresh-sqlite-db>
 * Requires the desktop bundle (its generated SQLite Prisma client + argon2). */
'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');

const repo = path.resolve(__dirname, '..', '..');
const bundleApi = path.join(repo, 'apps', 'desktop', 'dist-new-portable', 'win-unpacked', 'resources', 'server', 'api');
const dbPath = path.resolve(process.argv[2] || path.join(repo, 'rust', 'fixtures', 'data', 'myday.db'));
process.env.DATABASE_URL = 'file:' + dbPath.replace(/\\/g, '/');

const { PrismaClient } = require(path.join(bundleApi, 'node_modules', '@prisma', 'client'));
const argon2 = require(path.join(bundleApi, 'node_modules', 'argon2'));

const prisma = new PrismaClient();
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const d = (iso) => new Date(iso);

const SESSION_ALICE = 'alice-session-token-0123456789abcdefghijklmnopqrstuvwxyz';
const SESSION_BOB = 'bob-session-token-0123456789abcdefghijklmnopqrstuvwxyz01';
const SESSION_CAROL = 'carol-session-token-0123456789abcdefghijklmnopqrstuvwx';
const SESSION_DAVE = 'dave-session-token-0123456789abcdefghijklmnopqrstuvwxy';
const PASSWORD = 'Password123!';
const EXP = d('2099-01-01T00:00:00.000Z');

function session(token) {
  return { tokenHash: sha256(token), expiresAt: EXP, userAgent: 'fixture-recorder', ipAddress: '127.0.0.1' };
}

async function main() {
  const hash = await argon2.hash(PASSWORD);
  const users = {
    alice: { id: 'clh000000000000000000001', email: 'alice@example.com' },
    bob: { id: 'clh000000000000000000002', email: 'bob@example.com' },
    carol: { id: 'clh000000000000000000003', email: 'carol@example.com' },
    dave: { id: 'clh000000000000000000004', email: 'dave@example.com' },
  };
  await prisma.user.create({ data: { ...users.alice, passwordHash: hash, name: 'Alice Owner', timezone: 'UTC', locale: 'en', emailVerified: true } });
  await prisma.user.create({ data: { ...users.bob, passwordHash: hash, name: 'Bob Editor', timezone: 'UTC', locale: 'en', emailVerified: true } });
  await prisma.user.create({ data: { ...users.carol, passwordHash: hash, name: 'Carol Viewer', timezone: 'UTC', locale: 'en', emailVerified: true } });
  await prisma.user.create({ data: { ...users.dave, passwordHash: hash, name: 'Dave Outsider', timezone: 'UTC', locale: 'en', emailVerified: true } });

  await prisma.session.create({ data: { userId: users.alice.id, ...session(SESSION_ALICE) } });
  await prisma.session.create({ data: { userId: users.bob.id, ...session(SESSION_BOB) } });
  await prisma.session.create({ data: { userId: users.carol.id, ...session(SESSION_CAROL) } });
  await prisma.session.create({ data: { userId: users.dave.id, ...session(SESSION_DAVE) } });

  // Projects: Alpha owned by Alice with Bob=EDITOR, Carol=VIEWER. Beta owned by Bob (Alice not a member).
  await prisma.project.create({
    data: { id: 'clh000000000000000000101', ownerId: users.alice.id, name: 'Alpha Project', description: 'Main project', status: 'ACTIVE', priority: 'HIGH', createdAt: d('2026-12-01T09:00:00.000Z'), updatedAt: d('2026-12-01T09:00:00.000Z') },
  });
  await prisma.project.create({
    data: { id: 'clh000000000000000000102', ownerId: users.alice.id, name: 'Archived Project', description: null, status: 'COMPLETED', priority: 'LOW', createdAt: d('2026-11-01T09:00:00.000Z'), updatedAt: d('2026-11-01T09:00:00.000Z') },
  });
  await prisma.project.create({
    data: { id: 'clh000000000000000000103', ownerId: users.bob.id, name: 'Bob Private Project', description: 'Only Bob', status: 'ACTIVE', priority: 'MEDIUM', createdAt: d('2026-12-02T09:00:00.000Z'), updatedAt: d('2026-12-02T09:00:00.000Z') },
  });
  await prisma.projectMember.createMany({
    data: [
      { id: 'clh000000000000000001001', projectId: 'clh000000000000000000101', userId: users.alice.id, role: 'OWNER' },
      { id: 'clh000000000000000001002', projectId: 'clh000000000000000000101', userId: users.bob.id, role: 'EDITOR' },
      { id: 'clh000000000000000001003', projectId: 'clh000000000000000000101', userId: users.carol.id, role: 'VIEWER' },
      { id: 'clh000000000000000001004', projectId: 'clh000000000000000000103', userId: users.bob.id, role: 'OWNER' },
    ],
  });

  const tasks = [
    { id: 'clh000000000000000000201', userId: users.alice.id, title: 'Write migration plan', description: 'Plan the Rust migration', status: 'TODO', priority: 'HIGH', projectId: 'clh000000000000000000101', createdAt: d('2026-12-03T10:00:00.000Z'), updatedAt: d('2026-12-03T10:00:00.000Z') },
    { id: 'clh000000000000000000202', userId: users.alice.id, title: 'Review API contract', description: 'Check endpoint parity', status: 'COMPLETED', priority: 'MEDIUM', projectId: 'clh000000000000000000101', completedAt: d('2026-12-04T12:00:00.000Z'), createdAt: d('2026-12-03T11:00:00.000Z'), updatedAt: d('2026-12-04T12:00:00.000Z') },
    { id: 'clh000000000000000000203', userId: users.alice.id, title: 'Inbox task without project', description: null, status: 'TODO', priority: 'LOW', projectId: null, createdAt: d('2026-12-05T08:00:00.000Z'), updatedAt: d('2026-12-05T08:00:00.000Z') },
    { id: 'clh000000000000000000204', userId: users.bob.id, title: 'Bob task in Alpha', description: 'Bob edits this', status: 'TODO', priority: 'MEDIUM', projectId: 'clh000000000000000000101', createdAt: d('2026-12-04T09:00:00.000Z'), updatedAt: d('2026-12-04T09:00:00.000Z') },
    { id: 'clh000000000000000000205', userId: users.bob.id, title: 'Bob private task', description: 'Only Bob sees this', status: 'TODO', priority: 'MEDIUM', projectId: 'clh000000000000000000103', createdAt: d('2026-12-04T09:30:00.000Z'), updatedAt: d('2026-12-04T09:30:00.000Z') },
  ];
  for (const t of tasks) await prisma.task.create({ data: t });

  await prisma.tag.createMany({
    data: [
      { id: 'clh000000000000000000301', userId: users.alice.id, name: 'rust', color: '#ff6600', createdAt: d('2026-12-01T09:00:00.000Z') },
      { id: 'clh000000000000000000302', userId: users.alice.id, name: 'urgent', color: null, createdAt: d('2026-12-01T09:01:00.000Z') },
      { id: 'clh000000000000000000303', userId: users.bob.id, name: 'bob-tag', color: '#000000', createdAt: d('2026-12-01T09:02:00.000Z') },
    ],
  });
  await prisma.taskTag.create({ data: { taskId: 'clh000000000000000000201', tagId: 'clh000000000000000000301' } });

  await prisma.note.create({
    data: { id: 'clh000000000000000000401', userId: users.alice.id, title: 'Architecture note', content: 'SQLite stays unchanged', type: 'NOTE', projectId: 'clh000000000000000000101', createdAt: d('2026-12-03T10:00:00.000Z'), updatedAt: d('2026-12-03T10:00:00.000Z') },
  });
  await prisma.note.create({
    data: { id: 'clh000000000000000000402', userId: users.bob.id, title: 'Bob private note', content: 'Secret', type: 'NOTE', projectId: 'clh000000000000000000103', createdAt: d('2026-12-03T10:00:00.000Z'), updatedAt: d('2026-12-03T10:00:00.000Z') },
  });

  await prisma.habit.create({
    data: { id: 'clh000000000000000000501', userId: users.alice.id, name: 'Morning run', icon: 'run', color: '#22c55e', scheduleDays: '[1,2,3,4,5]', reminderTime: '07:00', position: 0, startDate: d('2026-12-01T00:00:00.000Z'), createdAt: d('2026-12-01T00:00:00.000Z'), updatedAt: d('2026-12-01T00:00:00.000Z') },
  });
  await prisma.habit.create({
    data: { id: 'clh000000000000000000502', userId: users.alice.id, name: 'Read', icon: 'book', color: '#3b82f6', scheduleDays: '[]', reminderTime: null, position: 1, startDate: d('2026-12-01T00:00:00.000Z'), createdAt: d('2026-12-01T00:00:00.000Z'), updatedAt: d('2026-12-01T00:00:00.000Z') },
  });
  await prisma.habitLog.create({
    data: { id: 'clh000000000000000000601', habitId: 'clh000000000000000000501', userId: users.alice.id, date: d('2026-12-01T00:00:00.000Z'), status: 'COMPLETED', note: '5km', completedAt: d('2026-12-01T07:10:00.000Z') },
  });

  await prisma.calendarEvent.create({
    data: { id: 'clh000000000000000000701', userId: users.alice.id, title: 'Team sync', description: 'Weekly sync', startAt: d('2026-12-20T10:00:00.000Z'), endAt: d('2026-12-20T11:00:00.000Z'), timezone: 'UTC', location: 'Room A', category: 'MEETING', priority: 'MEDIUM', status: 'CONFIRMED', projectId: 'clh000000000000000000101', createdAt: d('2026-12-01T09:00:00.000Z'), updatedAt: d('2026-12-01T09:00:00.000Z') },
  });

  await prisma.reminder.create({
    data: { id: 'clh000000000000000000801', userId: users.alice.id, title: 'Reminder for plan', remindAt: d('2026-12-21T09:00:00.000Z'), channel: 'BROWSER', status: 'SCHEDULED', taskId: 'clh000000000000000000201', createdAt: d('2026-12-01T09:00:00.000Z'), updatedAt: d('2026-12-01T09:00:00.000Z') },
  });
  // One notification due for the analytics worker to aggregate; notification cleanup ignores future expiry.
  await prisma.notification.createMany({
    data: [
      { id: 'clh000000000000000000901', userId: users.alice.id, type: 'REMINDER', title: 'Unread notice', message: 'You have a reminder', priority: 'NORMAL', read: false, createdAt: d('2026-12-10T09:00:00.000Z'), expiresAt: d('2099-01-01T00:00:00.000Z') },
      { id: 'clh000000000000000000902', userId: users.alice.id, type: 'SYSTEM', title: 'Read notice', message: 'Already read', priority: 'LOW', read: true, readAt: d('2026-12-11T09:00:00.000Z'), createdAt: d('2026-12-10T10:00:00.000Z'), expiresAt: d('2099-01-01T00:00:00.000Z') },
      { id: 'clh000000000000000000903', userId: users.bob.id, type: 'SYSTEM', title: 'Bob notice', message: 'Private', priority: 'NORMAL', read: false, createdAt: d('2026-12-10T09:00:00.000Z'), expiresAt: d('2099-01-01T00:00:00.000Z') },
    ],
  });

  await prisma.timeEntry.create({
    data: { id: 'clh000000000000000001001', userId: users.alice.id, taskId: 'clh000000000000000000201', startedAt: d('2026-12-10T09:00:00.000Z'), endedAt: d('2026-12-10T10:00:00.000Z'), durationMinutes: 60, source: 'MANUAL', note: 'Initial planning', createdAt: d('2026-12-10T09:00:00.000Z') },
  });

  await prisma.pushSubscription.create({
    data: { id: 'clh000000000000000001101', userId: users.alice.id, endpoint: 'https://fcm.googleapis.com/fcm/send/alice-fixture-endpoint', p256dh: 'BOrfixturep256dhkeymaterial0123456789abcdef', auth: 'fixture-auth-0123456789', userAgent: 'fixture', createdAt: d('2026-12-01T09:00:00.000Z'), updatedAt: d('2026-12-01T09:00:00.000Z') },
  });
  await prisma.totpBackupCode.create({
    data: { id: 'clh000000000000000001201', userId: users.alice.id, codeHash: sha256('unused-backup-code-hash-placeholder') },
  });

  // TOTP-enabled user Erin: secret "JBSWY3DPEHPK3PXP" (base32 of "Hello!\xDE\xAD\xBE\xEF") encrypted by setup helper below.
  console.log('Seeded fixture DB at', dbPath);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
