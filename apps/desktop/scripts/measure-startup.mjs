#!/usr/bin/env node
/**
 * Startup time of the packaged desktop app, from process launch until the
 * sign-in form is visible (web, API and proxy all up).
 *
 *   first launch   empty data directory, so it includes creating the database
 *   next launches  the everyday case; the median is the number to track
 *
 * Usage (after an unpacked build, see verify-packaged-e2e.mjs):
 *
 *   node apps/desktop/scripts/measure-startup.mjs [--runs 5] [--max-ms 3000]
 *
 * Without --max-ms it only reports. With it, the exit code is 1 when the
 * median of the next launches is slower. Set MYDAY_EXE to test another build.
 * Data and browser profile are throwaway directories: the operator's own app
 * data is never touched.
 */
import { _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { keepStartMenuEntry } from './keep-start-menu-entry.mjs';

const { values } = parseArgs({ options: { runs: { type: 'string', default: '5' }, 'max-ms': { type: 'string' } } });
const runs = Number(values.runs);
const maxMs = values['max-ms'] === undefined ? undefined : Number(values['max-ms']);
if (!Number.isInteger(runs) || runs < 1 || (maxMs !== undefined && !(maxMs > 0))) {
  console.error('--runs must be a positive integer and --max-ms a positive number.');
  process.exit(2);
}

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.resolve(process.env.MYDAY_EXE ?? path.join(desktopDir, 'dist-installer', 'win-unpacked', 'My Day.exe'));
if (!fs.existsSync(exe)) {
  console.error(`Packaged executable not found: ${exe}`);
  process.exit(2);
}

keepStartMenuEntry(exe);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'myday-startup-'));

async function launchOnce() {
  const startedAt = performance.now();
  const app = await electron.launch({
    executablePath: exe,
    args: [`--user-data-dir=${path.join(root, 'profile')}`],
    env: { ...process.env, MYDAY_DATA_DIR: path.join(root, 'data') },
    timeout: 120_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 120_000 });
    await page.locator('input[type="email"]').waitFor({ state: 'visible', timeout: 120_000 });
    return Math.round(performance.now() - startedAt);
  } finally {
    await app.close();
  }
}

try {
  console.log(`first launch: ${await launchOnce()} ms`);
  const times = [];
  for (let i = 0; i < runs; i += 1) times.push(await launchOnce());
  const sorted = times.toSorted((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(`next launches: ${times.join(', ')} ms; median ${median} ms`);
  if (maxMs !== undefined && median > maxMs) {
    console.error(`Startup median ${median} ms is over the ${maxMs} ms limit.`);
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
