#!/usr/bin/env node
/**
 * Build the Windows installers:
 *   1. `pnpm --filter @my-day/desktop compile`   (Electron main/preload -> dist/)
 *   2. `node scripts/prepare-resources.mjs`      (stage api/web/worker/prisma/node)
 *   3. electron-builder NSIS   -> dist-installer/My-Day-Setup-x64.exe
 *   4. electron-builder portable (optional, --no-portable to skip)
 *      -> dist-portable/My-Day-Portable-x64.exe
 *
 * Flags:
 *   --no-prepare   reuse an existing resources-stage/ (faster iteration)
 *   --no-portable  build only the NSIS installer
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

function run(command, argv, opts = {}) {
  console.log(`\n$ ${command} ${argv.join(' ')}`);
  execFileSync(command, argv, {
    cwd: opts.cwd ?? desktopDir,
    env: { ...process.env, ...(opts.env ?? {}) },
    stdio: 'inherit',
    // .CMD shims (pnpm, electron-builder) need a shell on Windows; the real
    // executables (process.execPath) must not, or "C:\Program Files\..."
    // is split at the first space.
    shell: opts.shell ?? process.platform === 'win32',
  });
}

const builderBin = path.join(
  desktopDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron-builder.CMD' : 'electron-builder',
);

console.log('=== 1/4 Compile Electron shell ===');
run('pnpm', ['--filter', '@my-day/desktop', 'compile'], { cwd: path.resolve(desktopDir, '..', '..') });

if (!args.has('--no-prepare')) {
  console.log('\n=== 2/4 Stage server resources ===');
  run(process.execPath, [path.join(desktopDir, 'scripts', 'prepare-resources.mjs')], { shell: false });
} else {
  console.log('\n=== 2/4 Skipping resource staging (--no-prepare) ===');
  if (!existsSync(path.join(desktopDir, 'resources-stage', 'api', 'dist', 'main.js'))) {
    throw new Error('resources-stage/ is incomplete; run without --no-prepare first.');
  }
}

console.log('\n=== 3/4 Build NSIS installer ===');
run(builderBin, ['--win', 'nsis', '--x64', '--config', 'electron-builder.yml']);

if (!args.has('--no-portable')) {
  console.log('\n=== 4/4 Build portable executable ===');
  run(builderBin, [
    '--win',
    'portable',
    '--x64',
    '--config',
    'electron-builder.yml',
    '-c.directories.output=dist-portable',
    '-c.artifactName=My-Day-Portable-x64.exe',
  ]);
}

console.log('\nDone. Installers are in apps/desktop/dist-installer/ (and dist-portable/).');
