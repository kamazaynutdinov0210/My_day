import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, Notification, shell, type IpcMainInvokeEvent } from 'electron';
import { isAllowedAiBaseUrl, loadAiConfig, type AiConfig } from './ai-config';
import { loadBackupConfig, type BackupConfig } from './backup-config';
import {
  DATA_SUBDIRS,
  dataPaths,
  ensureDataDir,
  rememberDataDir,
  resolveDataDir,
  type DataPaths,
} from './data-dir';
import type { ImportCandidate } from './preload';
import { APP_ID, POPUP_CLSID, popupsAllowed, ReminderPopups } from './reminder-popups';
import { resolveRuntimeLayout } from './runtime-layout';
import { loadOrCreateSecureSecrets } from './secure-config';
import { DesktopServices } from './services';
import { keepStartMenuEntry } from './start-menu-entry';
import { createBackup, dirSize, getStorageInfo, listBackups, readDatabaseMetadata, resolveBackupPath, verifySqliteFile } from './storage';
import { isAllowedAppNavigation, isExactAppOrigin, PendingDialogSelection } from './ipc-security';

let services: DesktopServices | null = null;
let paths: DataPaths | null = null;
let mainWindow: BrowserWindow | null = null;
let currentOrigin = '';
let busy = false;
let quitting = false;
/** One-shot dialog result for backup import (see ipc-security.ts). */
const pendingImport = new PendingDialogSelection();
/** Reminders and habits as Windows pop-ups. A click brings the window forward and tells the page where to go. */
const popups = new ReminderPopups({
  create: (options) => new Notification(options),
  open: (target) => {
    bringForward();
    mainWindow?.webContents.send('reminders:open', target);
  },
  refused: (error) => {
    logError(`Windows did not show a reminder: ${error}`);
    // Then at least the button in the taskbar blinks.
    if (!mainWindow?.isFocused()) mainWindow?.flashFrame(true);
  },
});

function appVersion(): string {
  return app.getVersion();
}

function logError(message: string): void {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    if (paths) {
      appendFileSync(path.join(paths.logsDir, 'errors', 'desktop-errors.log'), line);
    }
  } catch {
    // ignore
  }
  console.error(message);
}

function bringForward(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

/**
 * Windows shows pop-ups only for a program with an entry in the Start menu. Electron writes that entry when it is first
 * asked about pop-ups, and Windows needs a moment to notice it: so it is asked now, not when a reminder is due.
 */
function preparePopups(): void {
  try {
    const name = `${path.basename(process.execPath, '.exe')}.lnk`;
    const entry = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', name);
    // Does something only in the portable edition: that one runs from the temporary folder.
    const putBack = keepStartMenuEntry(entry, process.execPath, (file) => shell.readShortcutLink(file).target, app.getPath('temp'));
    app.on('quit', putBack);
    // Windows shuts down: then there is no 'quit'.
    app.on('browser-window-created', (_event, win) => win.on('session-end', putBack));
    Notification.isSupported();
    // A pop-up that Windows still had from before a restart: My Day no longer knows its page, but it comes forward.
    Notification.handleActivation(bringForward);
  } catch (err) {
    logError(`The reminder pop-ups could not be prepared: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function requireServices(event: IpcMainInvokeEvent): DesktopServices {
  if (!services || !paths) throw new Error('Desktop services are not ready yet.');
  // Exact parsed-origin compare, fail closed: an empty sender URL, an
  // unparseable URL, or a userinfo-trick URL (http://127.0.0.1:PORT@evil…)
  // must never reach the privileged handlers. startsWith() would pass all
  // of those — see ipc-security.ts.
  if (!isExactAppOrigin(event.sender.getURL(), currentOrigin)) {
    throw new Error('Refusing IPC from a non-application page.');
  }
  return services;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid request payload.');
  }
  return value as Record<string, unknown>;
}

function validateAiConfig(raw: unknown): AiConfig {
  const value = asRecord(raw);
  const provider = value.provider === 'openai' ? 'openai' : value.provider === 'openai-compatible' ? 'openai-compatible' : null;
  if (!provider) throw new Error('Invalid AI provider.');
  const model = typeof value.model === 'string' ? value.model.trim().slice(0, 100) : '';
  const baseUrl = typeof value.baseUrl === 'string' ? value.baseUrl.trim().slice(0, 500) : '';
  if (baseUrl && !isAllowedAiBaseUrl(baseUrl)) {
    throw new Error('AI endpoint must be an https:// URL (http:// is only allowed for loopback addresses).');
  }
  const temperature = typeof value.temperature === 'number' ? value.temperature : Number.NaN;
  const maxTokens = typeof value.maxTokens === 'number' ? value.maxTokens : Number.NaN;
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error('Invalid temperature.');
  if (!Number.isFinite(maxTokens) || maxTokens < 1 || maxTokens > 32000) throw new Error('Invalid max tokens.');
  return { provider, model, baseUrl, temperature, maxTokens: Math.floor(maxTokens) };
}

function validateBackupConfig(raw: unknown): BackupConfig {
  const value = asRecord(raw);
  return {
    automaticEnabled: value.automaticEnabled !== false,
    interval: value.interval === 'weekly' ? 'weekly' : 'daily',
    retentionCount: typeof value.retentionCount === 'number' ? value.retentionCount : 14,
  };
}

function folderForKind(kind: string): string {
  if (!paths) throw new Error('Desktop services are not ready yet.');
  switch (kind) {
    case 'data':
      return paths.root;
    case 'database':
      return paths.databaseDir;
    case 'backups':
      return paths.backupsDir;
    case 'manual-backups':
      return paths.manualBackupsDir;
    case 'attachments':
      return paths.attachmentsDir;
    case 'analytics':
      return path.join(paths.root, 'analytics');
    case 'exports':
      return path.join(paths.root, 'exports');
    case 'settings':
      return paths.settingsDir;
    case 'logs':
      return paths.logsDir;
    default:
      throw new Error('Unknown folder.');
  }
}

function stamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function summarizeImportCandidate(dir: string): ImportCandidate {
  const dbFile = path.join(dir, 'database', 'myday.db');
  let manifest: Record<string, unknown> = {};
  const manifestFile = path.join(dir, 'manifest.json');
  try {
    if (existsSync(manifestFile)) manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<string, unknown>;
  } catch {
    manifest = {};
  }
  return {
    path: dir,
    createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : undefined,
    appVersion: typeof manifest.appVersion === 'string' ? manifest.appVersion : undefined,
    schemaVersion: typeof manifest.schemaVersion === 'string' ? manifest.schemaVersion : undefined,
    sizeBytes: dirSize(dir),
    hasDatabase: verifySqliteFile(dbFile),
  };
}

async function changeDataDir(targetRaw: string): Promise<{ changed: boolean; dataDir: string }> {
  if (!services || !paths) throw new Error('Desktop services are not ready yet.');
  if (busy) throw new Error('Another storage operation is in progress.');
  const target = path.resolve(targetRaw);
  const oldPaths = paths;
  if (target === path.resolve(oldPaths.root)) return { changed: false, dataDir: target };
  if (existsSync(target)) {
    const entries = readdirSync(target);
    const looksLikeData = entries.includes('database') && (existsSync(path.join(target, 'database', 'database-metadata.json')) || existsSync(path.join(target, 'database', 'myday.db')));
    if (entries.length > 0 && !looksLikeData) {
      throw new Error('Choose an empty folder or an existing My Day data folder.');
    }
  }

  busy = true;
  let switched = false;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL('about:blank').catch(() => undefined);
    }
    await services.stopAll();

    const targetPaths = ensureDataDir(target, appVersion());
    for (const sub of DATA_SUBDIRS) {
      if (sub === 'cache') continue;
      const src = path.join(oldPaths.root, sub);
      if (existsSync(src)) {
        cpSync(src, path.join(target, sub), { recursive: true, force: true });
      }
    }
    if (existsSync(oldPaths.databaseFile)) {
      if (!verifySqliteFile(targetPaths.databaseFile)) throw new Error('Copied database failed verification.');
      if (sha256(oldPaths.databaseFile) !== sha256(targetPaths.databaseFile)) {
        throw new Error('Copied database does not match the source (hash mismatch).');
      }
    }

    rememberDataDir(target);
    switched = true;
    paths = targetPaths;
    services.paths = targetPaths;
    services.secrets = loadOrCreateSecureSecrets(targetPaths);
    services.aiConfig = loadAiConfig(targetPaths);
    services.backupConfig = loadBackupConfig(targetPaths);

    await services.runMigrations();
    currentOrigin = await services.start();
    if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(currentOrigin);
    return { changed: true, dataDir: target };
  } catch (err) {
    // Roll back to the previous data location; it was never modified.
    try {
      await services.stopAll();
      paths = oldPaths;
      services.paths = oldPaths;
      services.secrets = loadOrCreateSecureSecrets(oldPaths);
      services.aiConfig = loadAiConfig(oldPaths);
      services.backupConfig = loadBackupConfig(oldPaths);
      if (switched) rememberDataDir(oldPaths.root);
      await services.runMigrations();
      currentOrigin = await services.start();
      if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(currentOrigin);
    } catch {
      // The boot error dialog path handles a total failure.
    }
    throw err;
  } finally {
    busy = false;
  }
}

function registerIpc(): void {
  ipcMain.handle('desktop:get-info', (event) => {
    requireServices(event);
    return {
      isDesktop: true,
      platform: process.platform,
      version: appVersion(),
      dataDir: paths?.root ?? '',
      proxyOrigin: currentOrigin,
    };
  });

  ipcMain.handle('storage:get-info', (event) => {
    const svc = requireServices(event);
    return { ...getStorageInfo(svc.paths, appVersion()), backupConfig: svc.backupConfig };
  });

  ipcMain.handle('storage:save-backup-config', (event, payload: unknown) => {
    const svc = requireServices(event);
    return svc.updateBackupConfig(validateBackupConfig(payload));
  });

  ipcMain.handle('storage:open-folder', async (event, payload: unknown) => {
    requireServices(event);
    const kind = typeof asRecord(payload).kind === 'string' ? (payload as { kind: string }).kind : '';
    const folder = folderForKind(kind);
    mkdirSync(folder, { recursive: true });
    const error = await shell.openPath(folder);
    return { opened: !error };
  });

  ipcMain.handle('storage:choose-data-dir', async (event) => {
    requireServices(event);
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Choose My Day data folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return { changed: false };
    return changeDataDir(result.filePaths[0]);
  });

  ipcMain.handle('storage:create-backup', async (event) => {
    const svc = requireServices(event);
    if (busy) throw new Error('Another storage operation is in progress.');
    busy = true;
    try {
      return await svc.createBackup('manual', 'manual');
    } finally {
      busy = false;
    }
  });

  ipcMain.handle('storage:list-backups', (event) => {
    const svc = requireServices(event);
    return listBackups(svc.paths);
  });

  ipcMain.handle('storage:restore-backup', async (event, payload: unknown) => {
    const svc = requireServices(event);
    if (busy) throw new Error('Another storage operation is in progress.');
    const id = typeof asRecord(payload).id === 'string' ? (asRecord(payload).id as string) : '';
    if (!id) throw new Error('Missing backup id.');
    const backupDir = resolveBackupPath(svc.paths, id);
    busy = true;
    try {
      await svc.restoreBackup(backupDir);
      return { restored: true };
    } finally {
      busy = false;
    }
  });

  ipcMain.handle('storage:select-import', async (event) => {
    requireServices(event);
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Choose a My Day backup folder to import',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      pendingImport.clear();
      return null;
    }
    // Bind the subsequent restore to THIS dialog result (one-shot). The
    // restore handler ignores any renderer-supplied path entirely.
    const chosen = path.resolve(result.filePaths[0]);
    pendingImport.set(chosen);
    return summarizeImportCandidate(chosen);
  });

  ipcMain.handle('storage:restore-import', async (event) => {
    const svc = requireServices(event);
    if (busy) throw new Error('Another storage operation is in progress.');
    // Deliberately ignore any renderer-supplied path: only the folder the
    // user picked in the native dialog (storage:select-import) can be
    // restored, and only once. No pending selection → reject.
    const candidate = pendingImport.take();
    if (!candidate) throw new Error('No import folder selected. Choose a backup folder first.');
    const summary = summarizeImportCandidate(candidate);
    if (!summary.hasDatabase) throw new Error('Selected folder is not a valid My Day backup (database/myday.db missing).');
    busy = true;
    try {
      await svc.restoreBackup(candidate);
      return { restored: true };
    } finally {
      busy = false;
    }
  });

  ipcMain.handle('storage:verify-database', async (event) => {
    const svc = requireServices(event);
    return svc.verifyDatabase();
  });

  ipcMain.handle('storage:clear-cache', (event) => {
    const svc = requireServices(event);
    const cacheDir = svc.paths.cacheDir;
    const freedBytes = dirSize(cacheDir);
    if (existsSync(cacheDir)) {
      for (const entry of readdirSync(cacheDir)) {
        rmSync(path.join(cacheDir, entry), { recursive: true, force: true });
      }
    }
    return { freedBytes };
  });

  ipcMain.handle('storage:export-all', async (event) => {
    const svc = requireServices(event);
    if (busy) throw new Error('Another storage operation is in progress.');
    busy = true;
    try {
      const { backupDir } = await svc.createBackup('manual', 'export-all');
      const parent = path.join(svc.paths.root, 'exports', 'full-backups');
      mkdirSync(parent, { recursive: true });
      let dest = path.join(parent, `myday-export-${stamp()}`);
      while (existsSync(dest)) dest = path.join(parent, `myday-export-${stamp()}-${randomBytes(2).toString('hex')}`);
      cpSync(backupDir, dest, { recursive: true });
      return { path: dest };
    } finally {
      busy = false;
    }
  });

  ipcMain.handle('ai:get-config', (event) => {
    const svc = requireServices(event);
    return {
      config: svc.aiConfig,
      hasApiKey: Boolean(svc.secrets.aiApiKey),
      maskedApiKey: svc.secrets.aiApiKey ? `••••••••${svc.secrets.aiApiKey.slice(-4)}` : '',
    };
  });

  ipcMain.handle('ai:save-config', async (event, payload: unknown) => {
    const svc = requireServices(event);
    const value = asRecord(payload);
    const config = validateAiConfig(value.config);
    const apiKey = typeof value.apiKey === 'string' && value.apiKey.trim() ? value.apiKey.trim() : undefined;
    svc.updateAi(config, apiKey);
    await svc.restartApi();
    return {
      config: svc.aiConfig,
      hasApiKey: Boolean(svc.secrets.aiApiKey),
      maskedApiKey: svc.secrets.aiApiKey ? `••••••••${svc.secrets.aiApiKey.slice(-4)}` : '',
    };
  });

  ipcMain.handle('ai:set-api-key', async (event, payload: unknown) => {
    const svc = requireServices(event);
    const value = asRecord(payload);
    const apiKey = typeof value.apiKey === 'string' ? value.apiKey.trim() : '';
    if (apiKey.length < 8 || apiKey.length > 1000 || /\s/.test(apiKey)) {
      throw new Error('That does not look like a valid API key.');
    }
    svc.updateAi(svc.aiConfig, apiKey);
    await svc.restartApi();
    return {
      config: svc.aiConfig,
      hasApiKey: true,
      maskedApiKey: `••••••••${apiKey.slice(-4)}`,
    };
  });

  ipcMain.handle('ai:clear-api-key', async (event) => {
    const svc = requireServices(event);
    svc.clearAiApiKey();
    await svc.restartApi();
    return { config: svc.aiConfig, hasApiKey: false, maskedApiKey: '' };
  });

  ipcMain.handle('ai:test-connection', async (event) => {
    const svc = requireServices(event);
    return svc.testAiConnection();
  });

  ipcMain.handle('reminders:show', (event, payload: unknown) => {
    requireServices(event);
    popups.show(payload);
  });

  ipcMain.handle('reminders:allowed', (event) => {
    requireServices(event);
    return Notification.isSupported() && popupsAllowed();
  });

  ipcMain.handle('reminders:open-settings', (event) => {
    requireServices(event);
    return shell.openExternal('ms-settings:notifications');
  });
}

// Shown immediately while the local API/web processes and SQLite migrations
// come up, so the app window is visible in well under a second. The colours are
// those of the two default themes (Cream and Midnight in the web app's globals.css).
const SPLASH_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>My Day</title>
<style>
:root{color-scheme:light dark;--bg:#f5e9cf;--fg:#33291d;--track:#ead9b2;--btn:#f2b52b;--btn-fg:#2a1e08}
@media(prefers-color-scheme:dark){:root{--bg:#0b0a08;--fg:#f8f4e9;--track:#2e2b24;--btn:#ffcb33;--btn-fg:#1a1504}}
html,body{height:100%;margin:0;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{display:flex;align-items:center;justify-content:center}
.box{display:flex;flex-direction:column;align-items:center;gap:18px}
.brand{display:flex;align-items:center;gap:10px;font-size:22px;font-weight:600;letter-spacing:-.02em}
.icon{width:34px;height:34px;border-radius:11px;background:var(--btn);color:var(--btn-fg);display:flex;align-items:center;justify-content:center}
.spinner{width:22px;height:22px;border:2px solid var(--track);border-top-color:var(--btn);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spinner{animation:none}}
</style></head><body><div class="box"><div class="brand"><span class="icon"><svg width="34" height="34" viewBox="0 0 48 48" fill="currentColor" stroke="currentColor" stroke-width="5" stroke-linecap="round" aria-hidden="true"><path d="M12 30a12 12 0 0 1 24 0z" stroke="none"/><path d="M24 9v3M9.2 15.2l2 2M38.8 15.2l-2 2M10.5 36.5h27"/></svg></span><span>My Day</span></div><div class="spinner" role="status" aria-label="Starting"></div></div></body></html>`;

function createWindow(origin?: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'My Day',
    autoHideMenuBar: true,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0a08' : '#f5e9cf',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });
  mainWindow = win;
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The UI needs no device or OS-notification permission (this process shows
  // the reminder pop-ups; web push is a hosted-only feature). Deny every
  // permission at the session level so future renderer code or an injected
  // page cannot prompt.
  const ses = win.webContents.session;
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppNavigation(url, currentOrigin)) event.preventDefault();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  void win.loadURL(origin ?? `data:text/html;charset=utf-8,${encodeURIComponent(SPLASH_HTML)}`);
  return win;
}

async function boot(): Promise<void> {
  const layout = resolveRuntimeLayout();
  const dataDir = resolveDataDir();
  paths = ensureDataDir(dataDir, appVersion());
  services = new DesktopServices(layout, paths, appVersion());
  registerIpc();
  const win = createWindow();

  try {
    try {
      if (services.needsPreMigrationBackup()) {
        // A newer build ships migrations: snapshot the current data first so
        // an upgrade can be rolled back even if the daily backup isn't due.
        services.createPreMigrationBackup();
      } else if (services.maybeAutomaticBackupDue()) {
        services.createAutomaticBackupAtStartup();
      }
    } catch (err) {
      logError(`Startup backup failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    await services.runMigrations();
    currentOrigin = await services.start();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logError(`Startup failed: ${message}`);
    const metadata = paths ? readDatabaseMetadata(paths) : {};
    void metadata;
    void createBackup;
    await dialog.showErrorBox(
      'My Day could not start',
      `${message}\n\nYour data folder is:\n${paths?.root ?? dataDir}\n\nIf a database problem is reported, restore the latest backup from the backups folder there, or reinstall My Day. My Day never overwrites an existing database silently.`,
    );
    app.quit();
    return;
  }
  if (!win.isDestroyed()) void win.loadURL(currentOrigin);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // Only the packed program: a development run must not take over its entry in the Start menu.
  const packedForWindows = process.platform === 'win32' && app.isPackaged;
  if (packedForWindows) {
    app.setAppUserModelId(APP_ID);
    app.setToastActivatorCLSID(POPUP_CLSID);
  }

  app.on('second-instance', bringForward);

  // Defence in depth for any web contents created in the future: no popups,
  // no <webview> embedding, navigation stays inside the app origin.
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.on('will-navigate', (event, url) => {
      if (!isAllowedAppNavigation(url, currentOrigin)) event.preventDefault();
    });
  });

  app.whenReady().then(() => {
    if (packedForWindows) preparePopups();
    void boot();
  });

  app.on('before-quit', (event) => {
    if (quitting || !services) return;
    event.preventDefault();
    quitting = true;
    popups.closeAll();
    void services
      .stopAll()
      .catch(() => undefined)
      .finally(() => app.quit());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (!mainWindow && services && currentOrigin) createWindow(currentOrigin);
  });
}
