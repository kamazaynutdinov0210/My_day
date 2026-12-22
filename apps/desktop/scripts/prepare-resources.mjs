#!/usr/bin/env node
/**
 * Build + stage the server resources the Electron shell spawns at runtime:
 *
 *   resources-stage/
 *     api/                  Nest API (pnpm deploy --prod + dist + SQLite Prisma client + Prisma CLI)
 *     web/                  Next.js standalone server (+ .next/static + public)
 *     workers/reminders/    reminders worker (pnpm deploy --prod + dist + SQLite Prisma client)
 *     prisma/desktop/       SQLite schema + migrations (run by `prisma migrate deploy`)
 *     runtime/node.exe      bundled Node.js used for all child processes
 *
 * The Prisma client in the workspace is temporarily regenerated from the
 * desktop (SQLite) schema so the staged bundles embed the SQLite client;
 * the PostgreSQL client is restored afterwards (best effort, in `finally`).
 *
 * This mirrors the Docker production staging (docker/api.Dockerfile) but
 * targets Windows/Electron instead of containers.
 */
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Programmatic Next server launcher written into the staged web bundle.
// Honors PORT/HOSTNAME exactly like the standalone server.js it replaces.
const WEB_SERVER_LAUNCHER = `'use strict';
const { createServer } = require('node:http');
const { parse } = require('node:url');
const next = require('next');

const port = parseInt(process.env.PORT, 10) || 3000;
const hostname = process.env.HOSTNAME || '127.0.0.1';
const app = next({ dev: false, dir: __dirname, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const handleUpgrade = app.getUpgradeHandler();
  const server = createServer((req, res) => {
    const parsedUrl = parse(req.url, true);
    handle(req, res, parsedUrl).catch((err) => {
      console.error('Error handling request:', err);
      res.statusCode = 500;
      res.end('internal server error');
    });
  });
  server.on('upgrade', (req, socket) => {
    handleUpgrade(req, socket).catch(() => socket.destroy());
  });
  server.listen(port, hostname, () => {
    console.log('> Ready on http://' + hostname + ':' + port);
  });
}).catch((err) => {
  console.error('Failed to start web server:', err);
  process.exit(1);
});
`;

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(desktopDir, '..', '..');
const stage = path.join(desktopDir, 'resources-stage');

function run(command, args, opts = {}) {
  const label = `${command} ${args.join(' ')}`;
  console.log(`\n$ ${label}`);
  execFileSync(command, args, {
    cwd: opts.cwd ?? repoRoot,
    env: { ...process.env, ...(opts.env ?? {}) },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

function pnpm(args, opts = {}) {
  run('pnpm', args, opts);
}

/** Blocking pause for staging retries (the script is intentionally sequential). */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function copyIfExists(src, dest) {
  if (!existsSync(src)) {
    console.log(`! skipping missing path: ${src}`);
    return;
  }
  cpSync(src, dest, { recursive: true, dereference: true });
}

/** Locate the single generated Prisma client directory in the pnpm store. */
function findGeneratedClient() {
  const pnpmStore = path.join(repoRoot, 'node_modules', '.pnpm');
  const candidates = readdirSync(pnpmStore)
    .filter((name) => name.startsWith('@prisma+client@'))
    .map((name) => path.join(pnpmStore, name, 'node_modules', '.prisma', 'client'))
    .filter((dir) => existsSync(path.join(dir, 'index.js')));
  if (candidates.length === 0) {
    throw new Error('Generated Prisma client not found under node_modules/.pnpm (run `pnpm install` first).');
  }
  return candidates.sort()[0];
}

function findPnpmPackage(prefix) {
  const pnpmStore = path.join(repoRoot, 'node_modules', '.pnpm');
  const entries = readdirSync(pnpmStore)
    .filter((name) => name.startsWith(prefix))
    .sort();
  if (entries.length === 0) throw new Error(`pnpm package not found: ${prefix}`);
  return entries[0];
}

function removeCompiledSpecs(dir) {
  if (!existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed += removeCompiledSpecs(full);
    } else if (entry.name.endsWith('.spec.js') || entry.name.endsWith('.spec.js.map')) {
      rmSync(full, { force: true });
      removed += 1;
    }
  }
  return removed;
}

/**
 * pnpm deploy leaves a junction for the workspace package itself
 * (`.pnpm/node_modules/@my-day/<pkg>` -> the live source tree). Electron
 * Builder preserves that junction into win-unpacked and 7za then scans the
 * live source tree — slow, and it fails if a source file changes mid-build.
 * The staged runtime never resolves its own package by that name, so drop
 * the self-junction (the link only; rmdir on a Windows junction does not
 * touch the target).
 */
function removeSelfJunction(stagePkgRoot, packageName) {
  const link = path.join(
    stagePkgRoot,
    'node_modules',
    '.pnpm',
    'node_modules',
    '@my-day',
    packageName,
  );
  if (!existsSync(link)) return;
  try {
    rmdirSync(link);
  } catch {
    rmSync(link, { recursive: true, force: true });
  }
  console.log(`--- removed workspace self-junction @my-day/${packageName} from staged ${path.basename(stagePkgRoot)}`);
}

function stageDeployedPackage({ filter, destDir, distSrc, pkgDir }) {
  console.log(`\n--- staging ${filter} -> ${destDir}`);
  mkdirSync(path.dirname(destDir), { recursive: true });
  // pnpm deploy renames @prisma/client inside the destination; a leftover or
  // antivirus-scanned file makes that rename fail with EBUSY on Windows.
  // Start from an empty directory and retry a couple of times.
  // `--config.node-linker=hoisted` is load-bearing: the default isolated
  // pnpm layout only works while junctions survive. electron-builder/NSIS
  // (7za) dereference them into real copies, which drops the `.pnpm`
  // sibling context (e.g. Next's `styled-jsx` lives next to Next's `.pnpm`
  // entry, not at the top level) and the installed app dies with
  // MODULE_NOT_FOUND. The flat hoisted layout resolves identically before
  // and after dereferencing, so the presets below always deploy hoisted.
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      rmSync(destDir, { recursive: true, force: true });
      mkdirSync(destDir, { recursive: true });
      // Run from the package directory: pnpm 9 on Windows mis-resolves an
      // absolute deploy target when invoked from the workspace root with
      // --filter (it nests the target under the package directory).
      pnpm(['--filter', filter, 'deploy', '--prod', '--ignore-scripts', '--config.node-linker=hoisted', destDir], {
        cwd: pkgDir,
      });
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      console.log(`! deploy for ${filter} failed (attempt ${attempt}/3); retrying after a short pause`);
      sleepSync(3000);
    }
  }
  if (lastError) throw lastError;
  // Deploy copies package sources too; the compiled output replaces them.
  rmSync(path.join(destDir, 'src'), { recursive: true, force: true });
  rmSync(path.join(destDir, 'apps'), { recursive: true, force: true });
  copyIfExists(distSrc, path.join(destDir, 'dist'));
  const clientDest = path.join(destDir, 'node_modules', '.prisma', 'client');
  mkdirSync(path.dirname(clientDest), { recursive: true });
  cpSync(findGeneratedClient(), clientDest, { recursive: true, dereference: true });
}

let sqliteClientReady = false;
try {
  console.log('=== 1/6 Generate the SQLite Prisma client (temporary swap) ===');
  console.log(
    'If a dev API server is running it may hold the Prisma engine DLL open;\n' +
      'stop it first if generation fails with EPERM.',
  );
  pnpm(['exec', 'prisma', 'generate', '--schema', 'prisma/desktop/schema.prisma']);
  sqliteClientReady = true;
  const generated = findGeneratedClient();
  const marker = path.join(generated, 'schema.prisma');
  if (existsSync(marker)) {
    const schemaText = readFileSync(marker, 'utf8');
    if (!schemaText.includes('provider = "sqlite"')) {
      throw new Error(`Generated client does not look like the SQLite client (${marker}). Aborting staging.`);
    }
  }

  console.log('\n=== 2/6 Build workspace packages and servers ===');
  pnpm(['--filter', '@my-day/types', 'build']);
  pnpm(['--filter', '@my-day/api', 'build']);
  pnpm(['--filter', '@my-day/worker-reminders', 'build']);
  // NEXT_OUTPUT_STANDALONE=1 switches next.config.mjs to standalone output.
  // The /api rewrite destination is baked at build time but is never used in
  // desktop mode (the Electron loopback proxy intercepts /api first).
  pnpm(['--filter', '@my-day/web', 'build'], {
    env: {
      NEXT_OUTPUT_STANDALONE: '1',
      API_URL: 'http://127.0.0.1:3001',
      NEXT_PUBLIC_GOOGLE_CLIENT_ID: '',
    },
  });

  console.log('\n=== 3/6 Clean staging directory ===');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });

  console.log('\n=== 4/6 Stage API + reminders worker (pnpm deploy) ===');
  stageDeployedPackage({
    filter: '@my-day/api',
    destDir: path.join(stage, 'api'),
    distSrc: path.join(repoRoot, 'apps', 'api', 'dist'),
    pkgDir: path.join(repoRoot, 'apps', 'api'),
  });
  stageDeployedPackage({
    filter: '@my-day/worker-reminders',
    destDir: path.join(stage, 'workers', 'reminders'),
    distSrc: path.join(repoRoot, 'workers', 'reminders', 'dist'),
    pkgDir: path.join(repoRoot, 'workers', 'reminders'),
  });
  // Compiled unit tests are build output, not runtime code: never ship them.
  const removedSpecs =
    removeCompiledSpecs(path.join(stage, 'api', 'dist')) +
    removeCompiledSpecs(path.join(stage, 'workers', 'reminders', 'dist'));
  console.log(`--- removed ${removedSpecs} compiled test file(s) from the staged servers`);
  removeSelfJunction(path.join(stage, 'api'), 'api');
  removeSelfJunction(path.join(stage, 'workers', 'reminders'), 'worker-reminders');

  console.log('\n--- copying Prisma CLI into the staged API');
  const prismaStoreEntry = findPnpmPackage('prisma@5.22.0');
  const prismaPkgSrc = path.join(repoRoot, 'node_modules', '.pnpm', prismaStoreEntry, 'node_modules', 'prisma');
  const prismaDest = path.join(stage, 'api', 'node_modules', 'prisma');
  cpSync(prismaPkgSrc, prismaDest, { recursive: true, dereference: true });
  // The CLI needs its @prisma/* siblings (@prisma/engines incl. the Windows
  // schema/query engines, debug, fetch-engine, get-platform). In the pnpm
  // store `prisma` only links `engines`; `debug` & friends are siblings of
  // the *engines* package, so merge @prisma/* from both store entries,
  // dereferenced and overwriting the deploy junctions, so Node finds them
  // next to the physically-copied engines package.
  const prismaSiblingsDirs = [
    path.join(repoRoot, 'node_modules', '.pnpm', prismaStoreEntry, 'node_modules', '@prisma'),
    path.join(
      repoRoot,
      'node_modules',
      '.pnpm',
      findPnpmPackage('@prisma+engines@5.22.0'),
      'node_modules',
      '@prisma',
    ),
  ];
  for (const siblingsDir of prismaSiblingsDirs) {
    if (!existsSync(siblingsDir)) continue;
    for (const entry of readdirSync(siblingsDir, { withFileTypes: true })) {
      const dest = path.join(stage, 'api', 'node_modules', '@prisma', entry.name);
      // Remove first: dest may be a pnpm junction copied by `deploy`, which
      // cpSync refuses to overwrite with a (dereferenced) directory.
      rmSync(dest, { recursive: true, force: true });
      cpSync(path.join(siblingsDir, entry.name), dest, { recursive: true, dereference: true, force: true });
    }
  }

  console.log('\n=== 5/6 Stage web server + Prisma schema/migrations ===');
  // Next's standalone tracing does not materialize node_modules on this
  // Windows/pnpm workspace (standalone/node_modules ends up empty and its
  // server.js fails with "Cannot find module 'next'"). Mirror the Docker
  // web image instead: `pnpm deploy --prod` for the runtime deps, copy the
  // full .next build output, and ship a tiny programmatic server launcher
  // (server.js) honoring PORT/HOSTNAME like the standalone server does.
  pnpm(
    [
      '--filter',
      '@my-day/web',
      'deploy',
      '--prod',
      '--ignore-scripts',
      // Hoisted (flat) layout — see stageDeployedPackage: the isolated pnpm
      // layout breaks once NSIS dereferences junctions (styled-jsx not found
      // next to the installed copy of Next).
      '--config.node-linker=hoisted',
      path.join(stage, 'web'),
    ],
    { cwd: path.join(repoRoot, 'apps', 'web') },
  );
  rmSync(path.join(stage, 'web', 'src'), { recursive: true, force: true });
  const builtNextDir = path.join(repoRoot, 'apps', 'web', '.next');
  if (!existsSync(path.join(builtNextDir, 'BUILD_ID'))) {
    throw new Error(`Next build output not found at ${builtNextDir} (web build failed?).`);
  }
  cpSync(builtNextDir, path.join(stage, 'web', '.next'), { recursive: true, dereference: true });
  rmSync(path.join(stage, 'web', '.next', 'cache'), { recursive: true, force: true });
  rmSync(path.join(stage, 'web', '.next', 'standalone'), { recursive: true, force: true });
  copyIfExists(path.join(repoRoot, 'apps', 'web', 'public'), path.join(stage, 'web', 'public'));
  writeFileSync(path.join(stage, 'web', 'server.js'), WEB_SERVER_LAUNCHER);
  removeSelfJunction(path.join(stage, 'web'), 'web');

  copyIfExists(
    path.join(repoRoot, 'prisma', 'desktop', 'schema.prisma'),
    path.join(stage, 'prisma', 'desktop', 'schema.prisma'),
  );
  copyIfExists(
    path.join(repoRoot, 'prisma', 'desktop', 'migrations'),
    path.join(stage, 'prisma', 'desktop', 'migrations'),
  );

  console.log('\n=== 6/6 Bundle Node.js runtime ===');
  const runtimeDir = path.join(stage, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  cpSync(process.execPath, path.join(runtimeDir, 'node.exe'));

  const required = [
    path.join(stage, 'api', 'dist', 'main.js'),
    path.join(stage, 'api', 'node_modules', 'prisma', 'build', 'index.js'),
    path.join(stage, 'api', 'node_modules', '.prisma', 'client', 'index.js'),
    path.join(stage, 'web', 'server.js'),
    path.join(stage, 'web', '.next', 'BUILD_ID'),
    path.join(stage, 'web', 'node_modules', 'next', 'package.json'),
    path.join(stage, 'workers', 'reminders', 'dist', 'index.js'),
    path.join(stage, 'prisma', 'desktop', 'schema.prisma'),
    path.join(stage, 'runtime', 'node.exe'),
  ];
  const missing = required.filter((p) => !existsSync(p));
  if (missing.length > 0) {
    throw new Error(`Staging incomplete, missing:\n${missing.map((p) => `  - ${p}`).join('\n')}`);
  }
  console.log('\nStaging complete:', stage);
} catch (err) {
  console.error('\nprepare-resources failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  if (sqliteClientReady) {
    console.log('\n--- restoring the PostgreSQL Prisma client for local development');
    try {
      pnpm(['exec', 'prisma', 'generate', '--schema', 'prisma/schema.prisma']);
    } catch {
      console.warn('WARNING: could not restore the PostgreSQL Prisma client automatically.');
      console.warn('Run `pnpm db:generate` before using the Docker/server stack again.');
    }
  }
}
