#!/usr/bin/env node
/**
 * Authoritative packaged-app verification for the Windows desktop build.
 *
 * Drives the real unpacked `My Day.exe` (not a dev server) through the flows a
 * user depends on, with a throwaway data directory so the operator's own data
 * is never touched:
 *
 *   launch, permission denial, Privacy page from login, offline registration
 *   notice, sign-in, task creation, backup, database verification, AI config
 *   without a key (honest failure), restart persistence, automatic startup
 *   backup, restore with pre-restore snapshot, legal pages from Settings,
 *   clean quit.
 *
 * Usage (after `node apps/desktop/scripts/package-win.mjs` or an unpacked
 * `electron-builder --win dir` build):
 *
 *   node apps/desktop/scripts/verify-packaged-e2e.mjs
 *   $env:MYDAY_EXE="D:\path\to\My Day.exe"; node apps/desktop/scripts/verify-packaged-e2e.mjs
 *
 * The app UI is Russian (default locale). Exit code 0 means every assertion
 * passed; screenshots are written to %TEMP%\myday-packaged-e2e.
 */
import { _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepStartMenuEntry } from './keep-start-menu-entry.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const exe = path.resolve(
  process.env.MYDAY_EXE ?? path.join(repoRoot, 'apps', 'desktop', 'dist-installer', 'win-unpacked', 'My Day.exe'),
);
if (!fs.existsSync(exe)) {
  console.error(`Packaged executable not found: ${exe}\nBuild it first: node apps/desktop/scripts/package-win.mjs`);
  process.exit(2);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myday-e2e-'));
// MYDAY_DATA_DIR does not cover Electron's own profile: without this the run
// would share cookies and the single-instance lock with the installed app.
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myday-e2e-profile-'));
const shotDir = path.join(os.tmpdir(), 'myday-packaged-e2e');
fs.mkdirSync(shotDir, { recursive: true });

/** Windows shows the reminder pop-ups only for a program with an entry in the Start menu, so My Day writes one. */
const startMenuFile = keepStartMenuEntry(exe);

const stamp = () => new Date().toISOString().slice(11, 19).replace(/:/g, '');
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const email = `e2e-${Date.now()}@example.com`;
const password = 'Str0ng!Passw0rd9';
const taskTitle = `Packaged E2E ${Date.now()}`;
const taskTitle2 = `Restore should remove me ${Date.now()}`;

const failures = [];
const check = (label, ok, detail = '') => {
  if (ok) log(`PASS ${label}${detail ? ` (${detail})` : ''}`);
  else {
    log(`FAIL ${label}${detail ? ` (${detail})` : ''}`);
    failures.push(label);
  }
};

let step = 0;
let page;

const shot = async (label) => {
  if (!page) return;
  step += 1;
  const file = path.join(shotDir, `${String(step).padStart(2, '0')}-${label}-${stamp()}.png`);
  await page.screenshot({ path: file }).catch(() => {});
  log(`SCREENSHOT ${file}`);
};

async function launch() {
  const app = await electron.launch({
    executablePath: exe,
    args: [`--user-data-dir=${profileDir}`],
    env: { ...process.env, MYDAY_DATA_DIR: dataDir },
    timeout: 120000,
  });
  page = await app.firstWindow({ timeout: 120000 });
  await page.waitForLoadState('domcontentloaded');
  return app;
}

async function waitForApp() {
  await page.waitForFunction(
    () => Boolean(document.querySelector('input[type="email"]')) || Boolean(document.querySelector('a[href="/tasks"]')),
    null,
    { timeout: 120000 },
  );
}

async function submitLoginForm() {
  // The submit unmounts the form as navigation starts; a Playwright click or
  // evaluate can race that unmount and time out even though sign-in succeeds.
  // Dispatch with a short timeout, then verify via the app shell.
  await page
    .getByRole('button', { name: 'Войти', exact: true })
    .evaluate((el) => el.click(), undefined, { timeout: 5000 })
    .catch(() => {});
  await page.waitForSelector('a[href="/tasks"]', { timeout: 60000 });
}

async function signIn() {
  await page.waitForSelector('input[type="email"]', { timeout: 60000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[autocomplete="current-password"]', password);
  await submitLoginForm();
}

async function openTasks() {
  await page.goto(new URL('/tasks', page.url()).href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Новая задача', { timeout: 60000 });
}

async function createTask(title) {
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor({ timeout: 30000 });
  await dialog.getByRole('textbox', { name: 'Название', exact: true }).fill(title);
  await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
  await page.waitForSelector(`text=${title}`, { timeout: 60000 });
}

/** Opens one part of Settings and waits for a text that only this part shows. */
async function openSettings(part, text) {
  await page.goto(new URL(`/settings?part=${part}`, page.url()).href, { waitUntil: 'domcontentloaded' });
  await page.getByText(text, { exact: true }).first().waitFor({ timeout: 60000 });
}

function backupDirCount(kind) {
  const dir = path.join(dataDir, 'backups', kind);
  return fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
    : 0;
}

async function main() {
  log(`EXE=${exe}`);
  log(`DATA_DIR=${dataDir}`);
  let app;
  try {
    log('--- launch #1 ---');
    app = await launch();
    await waitForApp();
    const title = await page.title();
    check('window title', title.includes('My Day'), title);
    check('loopback origin', /^http:\/\/127\.0\.0\.1:\d+$/.test(new URL(page.url()).origin), new URL(page.url()).origin);
    check('desktop bridge exposed', await page.evaluate(() => Boolean(window.myDayDesktop)));
    const perms = await page.evaluate(async () => {
      const geo = await navigator.permissions
        .query({ name: 'geolocation' })
        .then((p) => p.state)
        .catch(() => 'error');
      const notif = await Notification.requestPermission();
      return { geo, notif };
    });
    check('geolocation permission denied', perms.geo === 'denied', perms.geo);
    check('notification permission denied', perms.notif === 'denied', perms.notif);
    const entryLeadsHere = () =>
      app.evaluate(
        ({ shell }, [file, program]) => {
          try {
            const { target, toastActivatorClsid } = shell.readShortcutLink(file);
            // The installer writes an entry too, but without this number.
            return target.toLowerCase() === program.toLowerCase() && Boolean(toastActivatorClsid);
          } catch {
            return false;
          }
        },
        [startMenuFile, exe],
      );
    // Written in the background. A build server may have no pop-ups at all, and then no entry is needed.
    if (await app.evaluate(({ Notification }) => Notification.isSupported())) {
      for (let i = 0; i < 20 && !(await entryLeadsHere()); i += 1) await sleep(500);
      check('Start menu entry for the reminder pop-ups', await entryLeadsHere());
    } else log('SKIP Start menu entry for the reminder pop-ups: this Windows has none');
    const popups = await page.evaluate(() => window.myDayDesktop.reminders.allowed());
    check('Windows says whether it allows pop-ups', typeof popups === 'boolean', String(popups));
    await shot('login');

    log('--- privacy page from login ---');
    await page.getByRole('link', { name: 'Политика конфиденциальности' }).click();
    await page.waitForURL('**/privacy', { timeout: 60000 });
    await page.waitForSelector('h1:has-text("Политика конфиденциальности")', { timeout: 60000 });
    check('privacy page renders', page.url().includes('/privacy'), page.url());
    await page.getByRole('link', { name: 'Вернуться в приложение' }).click();
    await waitForApp();
    check('privacy page returns to login', true);

    log('--- register (offline) ---');
    await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
    await page.getByLabel('Имя и фамилия').fill('Playwright Tester');
    await page.getByLabel('Электронная почта').fill(email);
    const newPw = page.locator('input[autocomplete="new-password"]');
    await newPw.nth(0).fill(password);
    await newPw.nth(1).fill(password);
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
    await page.waitForSelector('[role="status"]', { timeout: 60000 });
    const noticeText = (await page.locator('[role="status"]').innerText()).replace(/\s+/g, ' ');
    check('truthful offline registration notice', noticeText.includes('локальной базе'), noticeText);
    await shot('registered');

    log('--- sign in ---');
    await submitLoginForm();
    await waitForApp();
    if (await page.locator('input[type="email"]').count()) await signIn();
    check('signed in', (await page.locator('a[href="/tasks"]').count()) > 0, new URL(page.url()).pathname);
    await shot('dashboard');

    log('--- create task A ---');
    await openTasks();
    await createTask(taskTitle);
    check('task created', (await page.locator(`text=${taskTitle}`).count()) >= 1, taskTitle);
    await shot('task-created');

    log('--- settings: backup A ---');
    await openSettings('data', 'Копий пока нет');
    await page.getByRole('button', { name: 'Начать: Сделать копию сейчас', exact: true }).click();
    await page.waitForSelector('button:has-text("Восстановить")', { timeout: 120000 });
    check('manual backup listed', (await page.locator('button:has-text("Восстановить")').count()) >= 1);
    await shot('backup-created');

    log('--- verify database ---');
    await page.getByRole('button', { name: 'Проверить: Проверка базы данных', exact: true }).click();
    const inOrder = await page
      .getByText('База данных в порядке')
      .waitFor({ timeout: 30000 })
      .then(() => true, () => false);
    check('database integrity check reports success', inOrder);

    log('--- AI config without key ---');
    await openSettings('assistant', 'Не добавлен');
    check('AI key shown as unset', true);
    check(
      'AI test is not offered without a key',
      await page.getByRole('button', { name: 'Проверить: Подключение', exact: true }).isDisabled(),
    );
    const answer = await page.evaluate(() =>
      window.myDayDesktop.ai.testConnection().catch((err) => ({ ok: false, message: String(err) })),
    );
    check('AI test without key fails honestly', answer.ok === false, answer.message);
    await shot('ai-no-key');

    log('--- create task B (after backup) ---');
    await openTasks();
    await createTask(taskTitle2);
    check('task B created after backup', (await page.locator(`text=${taskTitle2}`).count()) >= 1);

    log('--- quit #1 ---');
    await app.close();
    await sleep(10000);
    app = undefined;

    // Simulate an upgrade: record an older schema version so the next launch
    // must snapshot the database before running migrations (the daily backup
    // is NOT due, so only the pre-migration path can create it).
    const metaFile = path.join(dataDir, 'database', 'database-metadata.json');
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    meta.schemaVersion = '19990101000000_legacy';
    fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
    log('PRE_MIGRATION_SCENARIO_FORCED=YES');

    log('--- launch #2 (session + data persistence) ---');
    app = await launch();
    await waitForApp();
    const sessionPersisted = (await page.locator('input[type="email"]').count()) === 0;
    if (!sessionPersisted) await signIn();
    check('session persisted across restart', sessionPersisted);
    await openTasks();
    await page.waitForSelector(`text=${taskTitle}`, { timeout: 60000 });
    const bVisible = await page.locator(`text=${taskTitle2}`).count();
    check('task A persisted', true);
    check('task B present before restore', bVisible > 0);
    const autoCount = backupDirCount('automatic');
    check('automatic startup backup created', autoCount >= 1, `count=${autoCount}`);
    const autoRoot = path.join(dataDir, 'backups', 'automatic');
    const autoManifests = fs.existsSync(autoRoot)
      ? fs
          .readdirSync(autoRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => path.join(autoRoot, entry.name, 'manifest.json'))
          .filter((file) => fs.existsSync(file))
          .map((file) => JSON.parse(fs.readFileSync(file, 'utf8')))
      : [];
    check(
      'pre-migration snapshot taken before upgrade',
      autoManifests.some((manifest) => manifest.reason === 'pre-migration'),
      autoManifests.map((manifest) => manifest.reason).join(', '),
    );
    const schemaAfter = JSON.parse(fs.readFileSync(metaFile, 'utf8')).schemaVersion;
    check('applied schema version recorded', schemaAfter !== '19990101000000_legacy', String(schemaAfter));
    await shot('restart-persisted');

    log('--- restore backup (workflow D) ---');
    await openSettings('data', 'Резервные копии');
    await page.getByRole('button', { name: /^Восстановить копию от/ }).last().click();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor({ timeout: 30000 });
    const confirmText = (await dialog.innerText()).replace(/\s+/g, ' ');
    check('restore confirmation explains the snapshot', confirmText.includes('резервную копию'), confirmText.slice(0, 160));
    await dialog.getByRole('button', { name: 'Восстановить', exact: true }).click();
    await page.getByText('Копия восстановлена').waitFor({ timeout: 180000 });
    await sleep(5000);
    const rowsAfter = await page.locator('button:has-text("Восстановить")').count();
    check('pre-restore snapshot added', rowsAfter >= 2, `rows=${rowsAfter}`);
    await shot('after-restore');

    await openTasks();
    await sleep(2000);
    const aAfter = await page.locator(`text=${taskTitle}`).count();
    const bAfter = await page.locator(`text=${taskTitle2}`).count();
    check('task A survived restore', aAfter >= 1);
    check('task B removed by restore', bAfter === 0);
    await shot('restore-verified');

    log('--- in-app legal pages from settings ---');
    await openSettings('legal', 'Условия использования');
    await page.getByRole('link', { name: 'Открыть: Условия использования', exact: true }).click();
    await page.waitForURL('**/terms', { timeout: 60000 });
    await page.waitForSelector('h1:has-text("Условия использования")', { timeout: 60000 });
    check('terms page renders', page.url().includes('/terms'), page.url());
    await page.getByRole('link', { name: 'Вернуться в приложение' }).click();
    await openSettings('legal', 'Условия использования');
    check('legal links reachable from settings', true);
    await shot('legal-terms');

    log('--- backup files on disk ---');
    const manualCount = backupDirCount('manual');
    check('manual backups on disk', manualCount >= 1, `count=${manualCount}`);
    check('automatic backups on disk', backupDirCount('automatic') >= 1);
    const dbSize = fs.statSync(path.join(dataDir, 'database', 'myday.db')).size;
    check('SQLite database exists and is non-empty', dbSize > 0, `${dbSize} bytes`);
    const leakedSecrets = [];
    for (const kind of ['manual', 'automatic']) {
      const base = path.join(dataDir, 'backups', kind);
      if (!fs.existsSync(base)) continue;
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const candidate = path.join(base, entry.name, 'settings', 'secure-config.json');
        if (fs.existsSync(candidate)) leakedSecrets.push(candidate);
      }
    }
    check('secure config excluded from every backup', leakedSecrets.length === 0, leakedSecrets.join(', '));

    log('--- quit #2 ---');
    await app.close();
    app = undefined;
    await sleep(4000);
  } catch (err) {
    log('FAILURE:', err && err.message ? err.message : err);
    failures.push('unhandled failure');
    await shot('failure');
    try {
      await app?.close();
    } catch {}
  } finally {
    log(`DATA_DIR_FINAL=${dataDir}`);
    log(`SHOTS=${shotDir}`);
    if (failures.length) {
      log(`RESULT=FAIL (${failures.length}): ${failures.join('; ')}`);
      process.exitCode = 1;
    } else {
      log('RESULT=PASS');
    }
  }
}

await main();
