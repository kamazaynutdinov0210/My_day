import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DataPaths } from './data-dir';

export interface RuntimeLayout {
  packaged: boolean;
  nodePath: string;
  runAsNode: boolean;
  apiEntry: string;
  apiCwd: string;
  webEntry: string;
  webCwd: string;
  workerEntry: string | null;
  workerCwd: string | null;
  prismaCli: string | null;
  prismaSchema: string | null;
  prismaMigrations: string | null;
}

export function findFreePort(host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function logToFile(paths: DataPaths, source: string, chunk: Buffer): void {
  const file = path.join(paths.logsDir, 'application', 'desktop.log');
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, `[${new Date().toISOString()}] [${source}] ${chunk}`);
  } catch {
    // Logging must never crash the shell.
  }
}

export interface SpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  paths: DataPaths;
  label: string;
}

export function spawnRuntime(layout: RuntimeLayout, entry: string, opts: SpawnOptions): ChildProcess {
  const env: NodeJS.ProcessEnv = { ...opts.env };
  if (layout.runAsNode) env.ELECTRON_RUN_AS_NODE = '1';
  const child = spawn(layout.nodePath, [entry], {
    cwd: opts.cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk: Buffer) => logToFile(opts.paths, `${opts.label}:stdout`, chunk));
  child.stderr?.on('data', (chunk: Buffer) => logToFile(opts.paths, `${opts.label}:stderr`, chunk));
  child.on('error', (err) => {
    try {
      appendFileSync(
        path.join(opts.paths.logsDir, 'errors', 'desktop-errors.log'),
        `[${new Date().toISOString()}] ${opts.label} spawn error: ${err.message}\n`,
      );
    } catch {
      // ignore
    }
  });
  return child;
}

export async function waitForHttp(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string>; intervalMs?: number } = {},
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const intervalMs = opts.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { headers: opts.headers });
      if (res.status < 500) return;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw lastError instanceof Error ? lastError : new Error(`Timed out waiting for ${url}`);
}

export async function stopChild(child: ChildProcess | null, label: string): Promise<void> {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  try {
    child.kill('SIGTERM');
  } catch {
    // fall through to force kill
  }
  const graceful = await Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)),
  ]);
  if (!graceful && child.pid) {
    try {
      const { execFile } = await import('node:child_process');
      await new Promise<void>((resolve) => {
        execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => resolve());
      });
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2000))]);
  }
  void label;
}

export function sqliteDatabaseUrl(databaseFile: string): string {
  const posix = databaseFile
    .replace(/\\/g, '/')
    .replace(/%/g, '%25')
    .replace(/ /g, '%20')
    .replace(/#/g, '%23')
    .replace(/\?/g, '%3F');
  return `file:${posix}`;
}

export function layoutResourceExists(p: string | null): boolean {
  return Boolean(p && existsSync(p));
}
