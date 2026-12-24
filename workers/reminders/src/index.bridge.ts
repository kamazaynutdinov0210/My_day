import { AsyncLocalStorage } from 'node:async_hooks';
import { registerHooks } from 'node:module';
import { Logger } from '@nestjs/common';
import {
  isAllowedPushEndpoint as originalIsAllowedPushEndpoint,
  MailService,
  processDueReminders,
  sendPushToUser,
} from './index';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `workers/reminders`, shim + record like ADR-022).
 * `processDueReminders` takes a Prisma client and a mailer, `sendPushToUser` reads `process.env`
 * and imports `web-push`: neither crosses napi. These exports run the REAL functions (and the
 * real `MailService.sendReminderEmail`) on in-memory fakes of Prisma, nodemailer, web-push's
 * `sendNotification` and the environment. Input is one JSON text (a scenario); output is the
 * call log plus the final state. Not imported by the app; delete it with the bridge at cut-over.
 *
 * Fakes, and what they keep from the real thing:
 * - Prisma (SQLite client, `DATABASE_URL=file:` for the call, ADR-012): `@updatedAt` is set to
 *   the real clock on every update that does not set `updatedAt` (shown as `"now()"`);
 *   `notification.create` / `reminder.update` are lazy like PrismaPromise and `$transaction`
 *   applies them all or none; `orderBy` ties keep table order (SQLite leaves ties unordered).
 * - `web-push`: fake `setVapidDetails` (records its arguments; web-push's own key and subject
 *   checks belong to the library and are tested with the Rust push client) and fake
 *   `sendNotification`. The production build (`tsc`, CommonJS) loads it with
 *   `__importStar(require('web-push'))`, so `.default` is the module; tsx keeps a native
 *   `import()`, where `.default` of this ESM package is undefined. The redirect below gives
 *   `index.ts` the production shape.
 * - nodemailer: a fake `createTransport` whose `sendMail` records the message.
 * - Nest `Logger` and `console.log/error/warn` are captured into the log.
 * Concurrency: `processDueReminders` runs reminders under `Promise.all`; with a real database
 * their interleaving is not fixed, so each reminder's calls are logged under its id, and the
 * shared phases (recovery, due query, claims, claimed query) in order.
 */

const INVALID = 'invalid scenario';
const TIME_MAX = 4_102_444_800_000; // 2100-01-01T00:00:00Z
const ENV_KEYS = [
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
  'EMAIL_FROM',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
] as const;

type Entry = Record<string, unknown>;
type Obj = Record<string, unknown>;

// ---------- log ----------

const group = new AsyncLocalStorage<string>();
let calls: Entry[] | null = null;
let perReminder = new Map<string, Entry[]>();

function log(entry: Entry): void {
  if (!calls) return;
  const id = group.getStore();
  if (id === undefined) {
    calls.push(entry);
    return;
  }
  let list = perReminder.get(id);
  if (!list) perReminder.set(id, (list = []));
  list.push(entry);
}

/** Dates as epoch milliseconds, `undefined` properties dropped (as Prisma and JSON do). */
function plain(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object' && value !== null) {
    const out: Obj = {};
    for (const [key, item] of Object.entries(value)) if (item !== undefined) out[key] = plain(item);
    return out;
  }
  return value;
}

function errorOf(err: unknown): Obj {
  return err instanceof Error ? { name: err.name, message: err.message } : { value: String(err) };
}

Logger.overrideLogger({
  log: (message: unknown, ...params: unknown[]) => log({ op: 'logger.log', message: plain(message), params: plain(params) }),
  error: (message: unknown, ...params: unknown[]) => log({ op: 'logger.error', message: plain(message), params: plain(params) }),
  warn: (message: unknown, ...params: unknown[]) => log({ op: 'logger.warn', message: plain(message), params: plain(params) }),
});

// ---------- scenario validation (any mismatch: TypeError 'invalid scenario') ----------

function fail(): never {
  throw new TypeError(INVALID);
}
function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function obj(value: unknown, required: readonly string[], optional: readonly string[]): Obj {
  if (!isObj(value)) fail();
  for (const key of required) if (!Object.hasOwn(value, key)) fail();
  for (const key of Object.keys(value)) if (!required.includes(key) && !optional.includes(key)) fail();
  return value;
}
function str(value: unknown): string {
  if (typeof value !== 'string' || !value.isWellFormed()) fail();
  return value;
}
function int(value: unknown, lo: number, hi: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < lo || value > hi) fail();
  return value + 0; // -0 -> 0
}
function list<T>(value: unknown, item: (v: unknown) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail();
  return value.map(item);
}
function strMap<T>(value: unknown, item: (v: unknown) => T): Map<string, T> {
  const out = new Map<string, T>();
  if (value === undefined) return out;
  if (!isObj(value)) fail();
  for (const [key, v] of Object.entries(value)) out.set(str(key), item(v));
  return out;
}
function unique(values: string[]): void {
  if (new Set(values).size !== values.length) fail();
}
function parse(input: unknown): unknown {
  if (typeof input !== 'string') fail();
  try {
    return JSON.parse(input);
  } catch {
    return fail();
  }
}

interface Faults {
  claimLost: Set<string>;
  vanish: Set<string>;
  mail: Map<string, string>;
  transaction: Map<string, string>;
  push: Map<string, number | null>;
}
function faultsOf(value: unknown, allowed: readonly (keyof Faults)[]): Faults {
  const f = value === undefined ? {} : obj(value, [], allowed);
  return {
    claimLost: new Set(list(f.claimLost, str)),
    vanish: new Set(list(f.vanish, str)),
    mail: strMap(f.mail, str),
    transaction: strMap(f.transaction, str),
    push: strMap(f.push, (v) => (v === null ? null : int(v, 100, 599))),
  };
}
function envOf(value: unknown): Map<string, string> {
  const env = strMap(value, str);
  for (const key of env.keys()) if (!(ENV_KEYS as readonly string[]).includes(key)) fail();
  return env;
}

interface ReminderRow {
  id: string;
  userId: string;
  title: string;
  remindAt: number;
  channel: string;
  status: string;
  retryCount: number;
  updatedAt: number | string;
  lastError: string | null;
  sentAt: number | null;
}
interface SubRow {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
interface UserRow {
  id: string;
  email: string;
  timezone: string;
}

function subOf(value: unknown): SubRow {
  const s = obj(value, ['id', 'userId', 'endpoint', 'p256dh', 'auth'], []);
  return { id: str(s.id), userId: str(s.userId), endpoint: str(s.endpoint), p256dh: str(s.p256dh), auth: str(s.auth) };
}
function subsOf(value: unknown): SubRow[] {
  const subs = list(value, subOf);
  unique(subs.map((s) => s.id));
  unique(subs.map((s) => s.endpoint));
  return subs;
}

// ---------- fakes ----------

let reminders: ReminderRow[] = [];
let subs: SubRow[] = [];
let notifications: Obj[] = [];
let users = new Map<string, UserRow>();
let faults: Faults = faultsOf(undefined, []);

function later(): Promise<void> {
  return Promise.resolve();
}

type Where = Record<string, unknown>;
function at(value: number | string): number {
  return typeof value === 'number' ? value : Number.POSITIVE_INFINITY; // "now()" is the real clock
}
function matches(row: Obj, where: Where): boolean {
  for (const [key, cond] of Object.entries(where)) {
    const value = row[key];
    if (isObj(cond) && !(cond instanceof Date)) {
      if ('in' in cond && !(cond.in as unknown[]).includes(value)) return false;
      if ('lt' in cond && !(at(value as number | string) < (cond.lt as Date).getTime())) return false;
      if ('lte' in cond && !(at(value as number | string) <= (cond.lte as Date).getTime())) return false;
    } else if (value !== (cond instanceof Date ? cond.getTime() : cond)) {
      return false;
    }
  }
  return true;
}
function applyData(row: ReminderRow, data: Obj): void {
  const target = row as unknown as Obj;
  for (const [key, value] of Object.entries(data)) target[key] = value instanceof Date ? value.getTime() : value;
  if (!('updatedAt' in data)) row.updatedAt = 'now()';
}
function project(row: Obj, select: Obj): Obj {
  const out: Obj = {};
  for (const key of Object.keys(select)) out[key] = row[key];
  return out;
}

/** PrismaPromise: runs only when awaited (or inside `$transaction`). */
class LazyOp {
  private promise?: Promise<unknown>;
  constructor(
    readonly name: string,
    readonly args: Obj,
    readonly exec: () => unknown,
    private readonly entry: (result: { ok: boolean }) => Entry,
  ) {}
  private run(): Promise<unknown> {
    this.promise ??= later().then(() => {
      try {
        const result = this.exec();
        log(this.entry({ ok: true }));
        return result;
      } catch (err) {
        log(this.entry({ ok: false }));
        throw err;
      }
    });
    return this.promise;
  }
  then<A, B>(onOk?: (v: unknown) => A, onErr?: (e: unknown) => B): Promise<A | B> {
    return this.run().then(onOk, onErr);
  }
  catch<B>(onErr: (e: unknown) => B): Promise<unknown> {
    return this.run().catch(onErr);
  }
}

function notFound(): Error {
  return new Error('Record to update not found.');
}

const prisma = {
  reminder: {
    async updateMany(args: { where: Where; data: Obj }) {
      await later();
      const id = args.where.id;
      if (typeof id === 'string' && faults.claimLost.has(id)) {
        // Another worker claimed the row between the due query and this conditional update.
        const row = reminders.find((r) => r.id === id);
        if (row) {
          row.status = 'PROCESSING';
          row.updatedAt = 'now()';
        }
      }
      let count = 0;
      for (const row of reminders) {
        if (matches(row as unknown as Obj, args.where)) {
          applyData(row, args.data);
          count += 1;
        }
      }
      log({ op: 'reminder.updateMany', args: plain(args), count });
      return { count };
    },
    async findMany(args: { where: Where; orderBy?: Obj; take?: number; select?: Obj; include?: Obj }) {
      await later();
      let rows = reminders.filter((r) => matches(r as unknown as Obj, args.where));
      if (args.orderBy) rows = [...rows].sort((a, b) => a.remindAt - b.remindAt); // stable: ties keep table order
      if (args.take !== undefined) rows = rows.slice(0, args.take);
      log({ op: 'reminder.findMany', args: plain(args), ids: rows.map((r) => r.id) });
      if (args.select) return rows.map((r) => project(r as unknown as Obj, args.select as Obj));
      return rows.map((r) => {
        const user = users.get(r.userId) as UserRow;
        const out: Obj = {
          ...r,
          remindAt: new Date(r.remindAt),
          updatedAt: typeof r.updatedAt === 'number' ? new Date(r.updatedAt) : new Date(),
          sentAt: r.sentAt === null ? null : new Date(r.sentAt),
          task: null,
          event: null,
        };
        // The reminder's first read in its Promise.all callback: from here on its calls are
        // logged under its id.
        Object.defineProperty(out, 'user', {
          enumerable: true,
          get() {
            group.enterWith(r.id);
            return { id: user.id, email: user.email, timezone: user.timezone };
          },
        });
        return out;
      });
    },
    update(args: { where: { id: string }; data: Obj }) {
      return new LazyOp(
        'reminder.update',
        args,
        () => {
          const row = reminders.find((r) => r.id === args.where.id);
          if (!row) throw notFound();
          applyData(row, args.data);
          return { ...row };
        },
        (result) => ({ op: 'reminder.update', args: plain(args), ...result }),
      );
    },
  },
  notification: {
    create(args: { data: Obj }) {
      return new LazyOp(
        'notification.create',
        args,
        () => {
          const row = plain(args.data) as Obj;
          notifications.push(row);
          return row;
        },
        (result) => ({ op: 'notification.create', args: plain(args), ...result }),
      );
    },
  },
  pushSubscription: {
    async findMany(args: { where: { userId: string }; select: Obj }) {
      await later();
      const rows = subs.filter((s) => matches(s as unknown as Obj, args.where));
      log({ op: 'pushSubscription.findMany', args: plain(args), ids: rows.map((s) => s.id) });
      return rows.map((s) => project(s as unknown as Obj, args.select));
    },
    delete(args: { where: { id: string } }) {
      return new LazyOp(
        'pushSubscription.delete',
        args,
        () => {
          const index = subs.findIndex((s) => s.id === args.where.id);
          if (index < 0) throw notFound();
          subs.splice(index, 1);
          return {};
        },
        (result) => ({ op: 'pushSubscription.delete', args: plain(args), ...result }),
      );
    },
  },
  async $transaction(ops: LazyOp[]) {
    await later();
    const entry: Entry = { op: '$transaction', ops: ops.map((o) => ({ op: o.name, args: plain(o.args) })) };
    const update = ops.find((o) => o.name === 'reminder.update');
    const target = update ? (update.args.where as { id: string }).id : undefined;
    if (target !== undefined && faults.vanish.has(target)) {
      // The user deleted the reminder while it was being delivered.
      reminders = reminders.filter((r) => r.id !== target);
      log({ op: 'reminder.vanish', id: target });
    }
    const fault = update ? faults.transaction.get((update.args.where as { id: string }).id) : undefined;
    if (fault !== undefined) {
      log({ ...entry, ok: false });
      throw new Error(fault);
    }
    const saved = { reminders: reminders.map((r) => ({ ...r })), notifications: [...notifications] };
    try {
      const results = ops.map((o) => o.exec());
      log({ ...entry, ok: true });
      return results;
    } catch (err) {
      reminders = saved.reminders;
      notifications = saved.notifications;
      log({ ...entry, ok: false });
      throw err;
    }
  },
};

// web-push: fake VAPID setup and delivery (delivery outcome keyed by endpoint in `faults.push`).
const fakeWebPush = {
  setVapidDetails(subject: string, publicKey: string, privateKey: string) {
    log({ op: 'webpush.setVapidDetails', args: [subject, publicKey, privateKey] });
  },
  async sendNotification(subscription: Obj, payload: string) {
    await later();
    const endpoint = subscription.endpoint as string;
    const entry: Entry = { op: 'webpush.sendNotification', subscription: plain(subscription), payload };
    if (faults.push.has(endpoint)) {
      const statusCode = faults.push.get(endpoint);
      log({ ...entry, statusCode: statusCode ?? null });
      throw statusCode === null
        ? new Error('push failed')
        : Object.assign(new Error('Received unexpected response code'), { statusCode });
    }
    log({ ...entry, statusCode: 201 });
    return { statusCode: 201 };
  },
};

const fakeNodemailer = {
  createTransport(options: { host: string; port: number; secure: boolean; auth?: Obj }) {
    log({
      op: 'nodemailer.createTransport',
      options: { host: options.host, port: String(options.port), secure: options.secure, auth: plain(options.auth) ?? null },
    });
    return {
      async sendMail(message: Obj) {
        await later();
        const fault = faults.mail.get(message.to as string);
        log({ op: 'nodemailer.sendMail', message: plain(message), ...(fault === undefined ? {} : { error: fault }) });
        if (fault !== undefined) throw new Error(fault);
        return { messageId: 'fake' };
      },
    };
  },
};

(globalThis as Record<string, unknown>).__remindersBridgeFakes = { webPush: fakeWebPush, nodemailer: fakeNodemailer };
const FAKE_URL = 'file:///__reminders_bridge_fake__/';
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = (context.parentURL ?? '').replaceAll('\\', '/');
    if ((specifier === 'web-push' || specifier === 'nodemailer') && /\/workers\/reminders\/src\/index\.ts$/.test(parent)) {
      return { url: `${FAKE_URL}${specifier}.mjs`, format: 'module', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(FAKE_URL)) {
      const name = url.endsWith('web-push.mjs') ? 'webPush' : 'nodemailer';
      const source =
        `const fake = globalThis.__remindersBridgeFakes.${name};\n` +
        'export const __esModule = true;\nexport default fake;\n' +
        (name === 'nodemailer' ? 'export const createTransport = (o) => fake.createTransport(o);\n' : '');
      return { format: 'module', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// ---------- runs ----------

async function withRun<T>(env: Map<string, string>, f: Faults, body: () => Promise<T>): Promise<T> {
  // Let warnings Node queued earlier (e.g. tsx's `module.register` deprecation) print first, so
  // they do not land in this run's console capture.
  await settle();
  const savedEnv = new Map<string, string | undefined>();
  for (const key of [...ENV_KEYS, 'DATABASE_URL']) savedEnv.set(key, process.env[key]);
  const savedConsole = { log: console.log, error: console.error, warn: console.warn };
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of env) process.env[key] = value;
  process.env.DATABASE_URL = 'file:./bridge-fake.db';
  calls = [];
  perReminder = new Map();
  faults = f;
  for (const name of ['log', 'error', 'warn'] as const) {
    console[name] = (...args: unknown[]) => log({ op: `console.${name}`, args: plain(args) });
  }
  try {
    return await body();
  } finally {
    Object.assign(console, savedConsole);
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    calls = null;
  }
}

/** Lets reminders still running after a rejected `Promise.all` finish (fakes use microtasks only). */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isAllowedPushEndpoint(value: unknown): boolean {
  return originalIsAllowedPushEndpoint(value);
}

/**
 * One `processDueReminders(prisma, new MailService(), new Date(now), batchSize)` call (default
 * `pushSender`, the real `sendPushToUser`). Scenario: `{ now, batchSize?, env?, users: [{ id,
 * email, timezone }], reminders: [{ id, userId, title, remindAt, channel, status, retryCount,
 * updatedAt, lastError?, sentAt? }], pushSubscriptions?: [{ id, userId, endpoint, p256dh, auth
 * }], faults?: { claimLost?: [id], vanish?: [id], mail?: { email: message }, transaction?: {
 * reminderId: message }, push?: { endpoint: status | null } } }`, times in epoch ms (1970..2100).
 * `vanish` deletes the reminder's row just before its delivery `$transaction`.
 */
export async function processDueRemindersOnce(input: string): Promise<Record<string, unknown>> {
  const s = obj(parse(input), ['now', 'users', 'reminders'], ['batchSize', 'env', 'pushSubscriptions', 'faults']);
  const now = int(s.now, 0, TIME_MAX);
  const batchSize = s.batchSize === undefined ? undefined : int(s.batchSize, 1, 1000);
  const env = envOf(s.env);
  const userRows = list(s.users, (v): UserRow => {
    const u = obj(v, ['id', 'email', 'timezone'], []);
    return { id: str(u.id), email: str(u.email), timezone: str(u.timezone) };
  });
  unique(userRows.map((u) => u.id));
  unique(userRows.map((u) => u.email));
  const userIds = new Set(userRows.map((u) => u.id));
  const reminderRows = list(s.reminders, (v): ReminderRow => {
    const r = obj(
      v,
      ['id', 'userId', 'title', 'remindAt', 'channel', 'status', 'retryCount', 'updatedAt'],
      ['lastError', 'sentAt'],
    );
    const row: ReminderRow = {
      id: str(r.id),
      userId: str(r.userId),
      title: str(r.title),
      remindAt: int(r.remindAt, 0, TIME_MAX),
      channel: str(r.channel),
      status: str(r.status),
      retryCount: int(r.retryCount, 0, 100),
      updatedAt: int(r.updatedAt, 0, TIME_MAX),
      lastError: r.lastError === undefined || r.lastError === null ? null : str(r.lastError),
      sentAt: r.sentAt === undefined || r.sentAt === null ? null : int(r.sentAt, 0, TIME_MAX),
    };
    if (!userIds.has(row.userId)) fail();
    return row;
  });
  unique(reminderRows.map((r) => r.id));
  const subRows = subsOf(s.pushSubscriptions);
  for (const sub of subRows) if (!userIds.has(sub.userId)) fail();
  const f = faultsOf(s.faults, ['claimLost', 'vanish', 'mail', 'transaction', 'push']);

  return withRun(env, f, async () => {
    reminders = reminderRows;
    subs = subRows;
    notifications = [];
    users = new Map(userRows.map((u) => [u.id, u]));
    let outcome: Obj;
    try {
      outcome = { result: await processDueReminders(prisma as never, new MailService(), new Date(now), batchSize) };
    } catch (err) {
      outcome = { error: errorOf(err) };
    }
    await settle();
    return {
      ...outcome,
      calls,
      reminders: [...perReminder.keys()].sort(byText).map((id) => ({ id, log: perReminder.get(id) })),
      state: {
        reminders: reminders.map((r) => ({ ...r })),
        notifications: [...notifications].sort((a, b) => byText(String(a.entityId), String(b.entityId))),
        pushSubscriptions: subs.map((sub) => ({ ...sub })),
      },
    };
  });
}

/**
 * One `sendPushToUser(prisma, userId, payload)` call. Scenario: `{ userId, payload: { title,
 * body, url }, env?, pushSubscriptions?, faults?: { push?: { endpoint: status | null } } }`.
 */
export async function sendPushToUserOnce(input: string): Promise<Record<string, unknown>> {
  const s = obj(parse(input), ['userId', 'payload'], ['env', 'pushSubscriptions', 'faults']);
  const userId = str(s.userId);
  const p = obj(s.payload, ['title', 'body', 'url'], []);
  const payload = { title: str(p.title), body: str(p.body), url: str(p.url) };
  const env = envOf(s.env);
  const subRows = subsOf(s.pushSubscriptions);
  const f = faultsOf(s.faults, ['push']);

  return withRun(env, f, async () => {
    reminders = [];
    subs = subRows;
    notifications = [];
    users = new Map();
    let outcome: Obj;
    try {
      outcome = { result: await sendPushToUser(prisma as never, userId, payload) };
    } catch (err) {
      outcome = { error: errorOf(err) };
    }
    await settle();
    return { ...outcome, calls, state: { pushSubscriptions: subs.map((sub) => ({ ...sub })) } };
  });
}

/**
 * One `new MailService().sendReminderEmail(email, title, new Date(remindAt), timezone)` call.
 * Scenario: `{ email, title, remindAt, timezone, env?, faults?: { mail?: { email: message } } }`.
 */
export async function sendReminderEmailOnce(input: string): Promise<Record<string, unknown>> {
  const s = obj(parse(input), ['email', 'title', 'remindAt', 'timezone'], ['env', 'faults']);
  const email = str(s.email);
  const title = str(s.title);
  const remindAt = int(s.remindAt, 0, TIME_MAX);
  const timezone = str(s.timezone);
  const env = envOf(s.env);
  const f = faultsOf(s.faults, ['mail']);

  return withRun(env, f, async () => {
    let outcome: Obj;
    try {
      await new MailService().sendReminderEmail(email, title, new Date(remindAt), timezone);
      outcome = { ok: true };
    } catch (err) {
      outcome = { error: errorOf(err) };
    }
    await settle();
    return { ...outcome, calls };
  });
}
