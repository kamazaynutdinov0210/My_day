import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadAiConfig, saveAiConfig, aiEnv, testAiProvider, type AiConfig } from './ai-config';
import { loadBackupConfig, saveBackupConfig, type BackupConfig } from './backup-config';
import type { DataPaths } from './data-dir';
import { startLocalProxy, type LocalProxy } from './local-proxy';
import type { RuntimeLayout } from './runtime';
import { findFreePort, spawnRuntime, sqliteDatabaseUrl, stopChild } from './runtime';
import { loadOrCreateSecureSecrets, saveSecureSecrets, type SecureSecrets } from './secure-config';
import {
  createBackup,
  pruneAutomaticBackups,
  readDatabaseMetadata,
  restoreFromBackupDir,
  updateDatabaseMetadata,
  verifySqliteFile,
  type BackupInfo,
} from './storage';

/**
 * Owns the local service processes (Nest API, Next.js server, reminders
 * worker) and the loopback proxy between the renderer and them. All three
 * backends bind 127.0.0.1 on ephemeral ports; the renderer only ever talks
 * to the proxy origin.
 */
export class DesktopServices {
  readonly layout: RuntimeLayout;
  readonly appVersion: string;
  paths: DataPaths;
  secrets: SecureSecrets;
  aiConfig: AiConfig;
  backupConfig: BackupConfig;

  private readonly token = randomBytes(32).toString('hex');
  private apiPort = 0;
  private webPort = 0;
  private proxyPort = 0;
  private proxy: LocalProxy | null = null;
  private apiChild: ChildProcess | null = null;
  private webChild: ChildProcess | null = null;
  private workerChild: ChildProcess | null = null;
  private started = false;

  constructor(layout: RuntimeLayout, paths: DataPaths, appVersion: string) {
    this.layout = layout;
    this.paths = paths;
    this.appVersion = appVersion;
    this.secrets = loadOrCreateSecureSecrets(paths);
    this.aiConfig = loadAiConfig(paths);
    this.backupConfig = loadBackupConfig(paths);
  }

  get proxyOrigin(): string {
    return `http://127.0.0.1:${this.proxyPort}`;
  }

  get apiHealthUrl(): string {
    return `http://127.0.0.1:${this.apiPort}/api/health`;
  }

  private apiEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: sqliteDatabaseUrl(this.paths.databaseFile),
      API_HOST: '127.0.0.1',
      API_PORT: String(this.apiPort),
      APP_URL: this.proxyOrigin,
      WEB_ORIGIN: this.proxyOrigin,
      COOKIE_SECURE: 'false',
      CSRF_SECRET: this.secrets.csrfSecret,
      TWO_FACTOR_ENCRYPTION_KEY: this.secrets.totpEncryptionKey,
      FEATURE_INTEGRATIONS: 'false',
      LOCAL_API_TOKEN: this.token,
      TRUST_PROXY: '1',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      METRICS_TOKEN: '',
      ...aiEnv(this.aiConfig, this.secrets.aiApiKey),
    };
  }

  private workerEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: sqliteDatabaseUrl(this.paths.databaseFile),
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
    };
  }

  async runMigrations(): Promise<void> {
    const { prismaCli, prismaSchema } = this.layout;
    if (!prismaCli || !existsSync(prismaCli) || !prismaSchema) {
      throw new Error('Database migration tooling is missing from this installation. Reinstall My Day and try again.');
    }
    const bundledVersion = this.bundledSchemaVersion();
    // Fast path: the local database already records the newest bundled
    // migration and is a valid SQLite file. Spawning `prisma migrate deploy`
    // on every launch costs several seconds for nothing.
    if (
      bundledVersion &&
      verifySqliteFile(this.paths.databaseFile) &&
      readDatabaseMetadata(this.paths).schemaVersion === bundledVersion
    ) {
      return;
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: sqliteDatabaseUrl(this.paths.databaseFile),
    };
    if (this.layout.runAsNode) env.ELECTRON_RUN_AS_NODE = '1';
    await new Promise<void>((resolve, reject) => {
      execFile(
        this.layout.nodePath,
        [prismaCli, 'migrate', 'deploy', '--schema', prismaSchema],
        { cwd: this.layout.apiCwd, env, windowsHide: true, timeout: 120_000 },
        (error, stdout, stderr) => {
          if (error) {
            reject(new Error(`Database migration failed. ${(stderr || stdout || error.message).slice(-600)}`));
            return;
          }
          // Record the applied version so the next launch only takes another
          // pre-migration snapshot when a newer schema actually ships.
          if (bundledVersion) {
            updateDatabaseMetadata(this.paths, { schemaVersion: bundledVersion }, this.appVersion);
          }
          resolve();
        },
      );
    });
  }

  /** Latest migration directory bundled with this build (e.g. 20261213000000_init). */
  private bundledSchemaVersion(): string | null {
    const dir = this.layout.prismaMigrations;
    if (!dir || !existsSync(dir)) return null;
    const versions = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    return versions.at(-1) ?? null;
  }

  /** True when this build ships a schema newer than the one recorded for the database. */
  needsPreMigrationBackup(): boolean {
    if (!existsSync(this.paths.databaseFile)) return false;
    const bundled = this.bundledSchemaVersion();
    if (!bundled) return false;
    // F-B4: a missing schemaVersion means "unknown" — e.g. right after a
    // restore, where the restored metadata is deliberately not trusted
    // (see dropSchemaVersionFromMetadata in storage.ts). Unknown must
    // snapshot before migrating, never silently skip the snapshot.
    const recorded = readDatabaseMetadata(this.paths).schemaVersion;
    return !recorded || bundled !== recorded;
  }

  /** Snapshot the current data before an upgrade runs database migrations. */
  createPreMigrationBackup(): void {
    createBackup(this.paths, {
      kind: 'automatic',
      reason: 'pre-migration',
      appVersion: this.appVersion,
      hasApiKey: Boolean(this.secrets.aiApiKey),
    });
    pruneAutomaticBackups(this.paths, this.backupConfig.retentionCount);
  }

  private async waitForChild(child: ChildProcess, url: string, headers: Record<string, string>, label: string): Promise<void> {
    const deadline = Date.now() + 90_000;
    let lastError: unknown = null;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`${label} exited early (code ${child.exitCode}). See logs in ${path.join(this.paths.logsDir, 'application')}.`);
      }
      try {
        const res = await fetch(url, { headers });
        if (res.status < 500) return;
        lastError = new Error(`HTTP ${res.status}`);
      } catch (err) {
        lastError = err;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw lastError instanceof Error ? lastError : new Error(`Timed out waiting for ${label}`);
  }

  private startApiChild(): ChildProcess {
    const child = spawnRuntime(this.layout, this.layout.apiEntry, {
      cwd: this.layout.apiCwd,
      env: this.apiEnv(),
      paths: this.paths,
      label: 'api',
    });
    this.apiChild = child;
    return child;
  }

  private startWorkerChild(): ChildProcess | null {
    if (!this.layout.workerEntry || !existsSync(this.layout.workerEntry)) return null;
    const child = spawnRuntime(this.layout, this.layout.workerEntry, {
      cwd: this.layout.workerCwd ?? this.layout.apiCwd,
      env: this.workerEnv(),
      paths: this.paths,
      label: 'reminders-worker',
    });
    this.workerChild = child;
    return child;
  }

  async startApiAndWorker(): Promise<void> {
    const api = this.startApiChild();
    await this.waitForChild(api, this.apiHealthUrl, { 'x-myday-local-token': this.token }, 'Local API');
    this.startWorkerChild();
  }

  async restartApi(): Promise<void> {
    await stopChild(this.workerChild, 'reminders-worker');
    await stopChild(this.apiChild, 'api');
    this.workerChild = null;
    this.apiChild = null;
    // Keep the same loopback ports: the proxy targets them by value, and the
    // exited child has released the API port before we respawn on it.
    await new Promise((resolve) => setTimeout(resolve, 250));
    await this.startApiAndWorker();
  }

  async start(): Promise<string> {
    if (this.started) return this.proxyOrigin;
    this.apiPort = await findFreePort();
    this.webPort = await findFreePort();
    this.proxyPort = await findFreePort();

    const webEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(this.webPort),
      HOSTNAME: '127.0.0.1',
    };
    // Start the Next server and the API together and wait for both health
    // checks in parallel — startup is roughly half the sequential latency.
    const api = this.startApiChild();
    this.webChild = spawnRuntime(this.layout, this.layout.webEntry, {
      cwd: this.layout.webCwd,
      env: webEnv,
      paths: this.paths,
      label: 'web',
    });
    await Promise.all([
      this.waitForChild(this.webChild, `http://127.0.0.1:${this.webPort}/`, {}, 'Web server'),
      this.waitForChild(api, this.apiHealthUrl, { 'x-myday-local-token': this.token }, 'Local API'),
    ]);
    this.startWorkerChild();

    this.proxy = await startLocalProxy({
      apiPort: this.apiPort,
      webPort: this.webPort,
      proxyPort: this.proxyPort,
      token: this.token,
    });
    const res = await fetch(`${this.proxyOrigin}/api/health`, {
      headers: { 'x-myday-local-token': this.token },
    }).catch(() => null);
    if (!res || res.status >= 500) {
      throw new Error('Local services started but the health check through the desktop proxy failed.');
    }
    this.started = true;
    return this.proxyOrigin;
  }

  async stopAll(): Promise<void> {
    await stopChild(this.workerChild, 'reminders-worker');
    await stopChild(this.apiChild, 'api');
    await stopChild(this.webChild, 'web');
    this.workerChild = null;
    this.apiChild = null;
    this.webChild = null;
    if (this.proxy) {
      await this.proxy.close().catch(() => undefined);
      this.proxy = null;
    }
    this.started = false;
  }

  async stopApiAndWorker(): Promise<void> {
    await stopChild(this.workerChild, 'reminders-worker');
    await stopChild(this.apiChild, 'api');
    this.workerChild = null;
    this.apiChild = null;
  }

  /** Backup with the API/worker stopped (assumes migrations already ran). */
  async createBackup(kind: 'manual' | 'automatic', reason: string): Promise<{ backupDir: string }> {
    const wasRunning = Boolean(this.apiChild);
    await this.stopApiAndWorker();
    try {
      const result = createBackup(this.paths, {
        kind,
        reason,
        appVersion: this.appVersion,
        hasApiKey: Boolean(this.secrets.aiApiKey),
      });
      if (kind === 'automatic') {
        pruneAutomaticBackups(this.paths, this.backupConfig.retentionCount);
      }
      return { backupDir: result.backupDir };
    } finally {
      if (wasRunning) await this.startApiAndWorker().catch(() => undefined);
    }
  }

  async restoreBackup(backupDir: string): Promise<void> {
    const wasRunning = Boolean(this.apiChild);
    await this.stopApiAndWorker();
    try {
      // Safety net: snapshot the current state before overwriting anything.
      if (existsSync(this.paths.databaseFile)) {
        createBackup(this.paths, {
          kind: 'manual',
          reason: 'pre-restore',
          appVersion: this.appVersion,
          hasApiKey: Boolean(this.secrets.aiApiKey),
        });
      }
      restoreFromBackupDir(this.paths, backupDir);
      if (!verifySqliteFile(this.paths.databaseFile)) {
        throw new Error('Restored database failed integrity verification.');
      }
      this.aiConfig = loadAiConfig(this.paths);
    } finally {
      if (wasRunning) await this.startApiAndWorker();
    }
  }

  async verifyDatabase(): Promise<{ ok: boolean; checkedAt: string }> {
    const checkedAt = new Date().toISOString();
    if (this.apiChild && this.apiChild.exitCode === null) {
      const res = await fetch(this.apiHealthUrl, {
        headers: { 'x-myday-local-token': this.token },
      }).catch(() => null);
      const ok = Boolean(res && res.status < 500);
      if (ok) updateDatabaseMetadata(this.paths, { lastIntegrityCheckAt: checkedAt }, this.appVersion);
      return { ok, checkedAt };
    }
    const ok = verifySqliteFile(this.paths.databaseFile);
    if (ok) updateDatabaseMetadata(this.paths, { lastIntegrityCheckAt: checkedAt }, this.appVersion);
    return { ok, checkedAt };
  }

  async testAiConnection(): Promise<{ ok: boolean; message: string }> {
    // Test directly from the trusted main process with the DPAPI-held key;
    // no browser session or user data is involved.
    return testAiProvider(this.aiConfig, this.secrets.aiApiKey);
  }

  updateAi(config: AiConfig, apiKey?: string): AiConfig {
    this.aiConfig = saveAiConfig(this.paths, config);
    if (typeof apiKey === 'string') {
      this.secrets = { ...this.secrets, aiApiKey: apiKey.trim() };
      saveSecureSecrets(this.paths, this.secrets);
    }
    return this.aiConfig;
  }

  clearAiApiKey(): void {
    this.secrets = { ...this.secrets, aiApiKey: '' };
    saveSecureSecrets(this.paths, this.secrets);
  }

  updateBackupConfig(config: BackupConfig): BackupConfig {
    this.backupConfig = saveBackupConfig(this.paths, config);
    return this.backupConfig;
  }

  maybeAutomaticBackupDue(): boolean {
    if (!this.backupConfig.automaticEnabled) return false;
    if (!existsSync(this.paths.databaseFile)) return false;
    const backups = readDatabaseMetadata(this.paths).lastBackupAt;
    const last = typeof backups === 'string' ? Date.parse(backups) : Number.NaN;
    const intervalMs = this.backupConfig.interval === 'weekly' ? 7 * 86_400_000 : 86_400_000;
    return Number.isNaN(last) || Date.now() - last >= intervalMs;
  }

  /** Direct (services-stopped) automatic backup used during startup. */
  createAutomaticBackupAtStartup(): void {
    createBackup(this.paths, {
      kind: 'automatic',
      reason: 'automatic-startup',
      appVersion: this.appVersion,
      hasApiKey: Boolean(this.secrets.aiApiKey),
    });
    pruneAutomaticBackups(this.paths, this.backupConfig.retentionCount);
  }

  lastBackupInfo(): BackupInfo | null {
    const metadata = readDatabaseMetadata(this.paths);
    void metadata;
    return null;
  }
}
