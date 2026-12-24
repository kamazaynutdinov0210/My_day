#!/usr/bin/env node
/**
 * Build + stage the server resources the Electron shell spawns at runtime:
 *
 *   resources-stage/
 *     api/                  Nest API (locked prod deps + dist + SQLite Prisma client + Prisma CLI)
 *     web/                  Next.js server (locked next/react + .next + public)
 *     workers/reminders/    reminders worker (locked prod deps + dist + SQLite Prisma client)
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

/** Keep only this package's importer in the lockfile, reduced to `names`. */
function singleImporterLockfile(importer, names) {
  const lock = readFileSync(path.join(repoRoot, 'pnpm-lock.yaml'), 'utf8').replace(/\r\n/g, '\n');
  const start = lock.indexOf('\nimporters:\n') + 1;
  const end = lock.indexOf('\npackages:\n') + 1;
  if (start === 0 || end === 0) throw new Error('Unrecognised pnpm-lock.yaml layout.');
  const block = lock
    .slice(start, end)
    .split(/^(?= {2}\S)/m)
    .find((part) => part.startsWith(`  ${importer}:\n`));
  const section = block?.split(/^(?= {4}\S)/m).find((part) => part.startsWith('    dependencies:\n'));
  const entries = (section ?? '')
    .split(/^(?= {6}\S)/m)
    .slice(1)
    .filter((entry) => names.includes(/^ {6}'?([^':]+)'?:/.exec(entry)?.[1]));
  if (entries.length !== names.length) {
    throw new Error(`pnpm-lock.yaml has ${entries.length} of ${names.length} dependencies for ${importer}.`);
  }
  return `${lock.slice(0, start)}importers:\n\n  .:\n    dependencies:\n${entries.join('').trimEnd()}\n\n${lock.slice(end)}`;
}

/**
 * Install one workspace package's production dependencies into destDir,
 * exactly as pinned in pnpm-lock.yaml.
 *
 * Not `pnpm deploy`: pnpm 9 ignores the lockfile there and resolves every
 * range afresh, so the app would ship versions that were never tested or
 * audited. Instead destDir becomes a one-package workspace whose lockfile is
 * cut from ours, and `--frozen-lockfile` fails on any mismatch.
 *
 * `node-linker=hoisted` is load-bearing: the default isolated layout only
 * works while junctions survive. electron-builder/NSIS (7za) dereference them
 * into real copies, which loses the `.pnpm` sibling context and the installed
 * app dies with MODULE_NOT_FOUND. A flat layout resolves the same either way.
 */
function installLocked({ importer, destDir, only }) {
  console.log(`\n--- installing locked dependencies of ${importer} -> ${destDir}`);
  const pkgFile = path.join(repoRoot, importer, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
  const rootPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const names = only ?? Object.keys(pkg.dependencies).filter((name) => !pkg.dependencies[name].startsWith('workspace:'));
  const manifest = {
    name: pkg.name,
    private: true,
    packageManager: rootPkg.packageManager,
    dependencies: Object.fromEntries(names.map((name) => [name, pkg.dependencies[name]])),
    pnpm: rootPkg.pnpm,
  };
  // A leftover or antivirus-scanned file can fail the install with EBUSY on
  // Windows, so start from an empty directory and retry a couple of times.
  for (let attempt = 1; ; attempt += 1) {
    try {
      rmSync(destDir, { recursive: true, force: true });
      mkdirSync(destDir, { recursive: true });
      writeFileSync(path.join(destDir, 'package.json'), JSON.stringify(manifest, null, 2));
      writeFileSync(path.join(destDir, 'pnpm-lock.yaml'), singleImporterLockfile(importer, names));
      // Own workspace root, otherwise pnpm walks up and installs the monorepo.
      writeFileSync(path.join(destDir, 'pnpm-workspace.yaml'), 'packages: []\n');
      pnpm(['install', '--prod', '--frozen-lockfile', '--ignore-scripts', '--config.node-linker=hoisted'], {
        cwd: destDir,
      });
      break;
    } catch (err) {
      if (attempt === 3) throw err;
      console.log(`! install for ${importer} failed (attempt ${attempt}/3); retrying after a short pause`);
      sleepSync(3000);
    }
  }
  rmSync(path.join(destDir, 'pnpm-lock.yaml'));
  rmSync(path.join(destDir, 'pnpm-workspace.yaml'));
  cpSync(pkgFile, path.join(destDir, 'package.json'));
}

/** Remove installed packages the packaged app never loads. */
function prunePackages(stagePkgRoot, names) {
  for (const name of names) {
    rmSync(path.join(stagePkgRoot, 'node_modules', name), { recursive: true, force: true });
  }
}

/** Source maps, type declarations and Prisma's unused WASM engines: never loaded at runtime. */
function removeNonRuntimeFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) removeNonRuntimeFiles(full);
    else if (/\.map$|\.d\.[cm]?ts$|^query_engine_bg\./.test(entry.name)) rmSync(full, { force: true });
  }
}

function stageServerPackage({ importer, destDir }) {
  installLocked({ importer, destDir });
  cpSync(path.join(repoRoot, importer, 'dist'), path.join(destDir, 'dist'), { recursive: true });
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

  console.log('\n=== 4/6 Stage API + reminders worker ===');
  const apiStage = path.join(stage, 'api');
  const workerStage = path.join(stage, 'workers', 'reminders');
  stageServerPackage({ importer: 'apps/api', destDir: apiStage });
  stageServerPackage({ importer: 'workers/reminders', destDir: workerStage });
  // The API's only workspace dependency; not in the lockfile install above.
  for (const item of ['package.json', 'dist']) {
    cpSync(path.join(repoRoot, 'packages', 'types', item), path.join(apiStage, 'node_modules', '@my-day', 'types', item), {
      recursive: true,
    });
  }
  // Swagger UI is only served outside production; the worker never migrates.
  prunePackages(apiStage, ['swagger-ui-dist']);
  prunePackages(workerStage, ['prisma']);
  // Compiled unit tests are build output, not runtime code: never ship them.
  const removedSpecs =
    removeCompiledSpecs(path.join(stage, 'api', 'dist')) +
    removeCompiledSpecs(path.join(stage, 'workers', 'reminders', 'dist'));
  console.log(`--- removed ${removedSpecs} compiled test file(s) from the staged servers`);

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
      rmSync(dest, { recursive: true, force: true });
      cpSync(path.join(siblingsDir, entry.name), dest, {
        recursive: true,
        dereference: true,
        // @prisma/engines keeps a second copy of its binaries in a download cache.
        filter: (src) => path.basename(src) !== '.cache',
      });
    }
  }
  // Prisma looks for the query engine in @prisma/engines first, so the copy
  // next to the CLI is dead weight. Do not remove the @prisma/engines one:
  // `migrate deploy` would then try to download it and fail offline.
  rmSync(path.join(prismaDest, 'query_engine-windows.dll.node'), { force: true });

  console.log('\n=== 5/6 Stage web server + Prisma schema/migrations ===');
  // Next's standalone tracing does not materialize node_modules on this
  // Windows/pnpm workspace (standalone/node_modules ends up empty and its
  // server.js fails with "Cannot find module 'next'"). Install the runtime
  // deps, copy the full .next build output, and ship a tiny programmatic
  // server launcher (server.js) honoring PORT/HOSTNAME like the standalone
  // server does. Every other web dependency is already bundled into .next.
  const webStage = path.join(stage, 'web');
  installLocked({ importer: 'apps/web', destDir: webStage, only: ['next', 'react', 'react-dom'] });
  // Build-time compiler, image optimizer (next/image is not used) and an
  // optional test peer of Next: none are loaded by the production server.
  prunePackages(webStage, ['@next/swc-win32-x64-msvc', 'sharp', '@img', '@playwright', 'playwright', 'playwright-core']);
  cpSync(path.join(repoRoot, 'apps', 'web', 'next.config.mjs'), path.join(webStage, 'next.config.mjs'));
  const builtNextDir = path.join(repoRoot, 'apps', 'web', '.next');
  if (!existsSync(path.join(builtNextDir, 'BUILD_ID'))) {
    throw new Error(`Next build output not found at ${builtNextDir} (web build failed?).`);
  }
  cpSync(builtNextDir, path.join(stage, 'web', '.next'), { recursive: true, dereference: true });
  rmSync(path.join(stage, 'web', '.next', 'cache'), { recursive: true, force: true });
  rmSync(path.join(stage, 'web', '.next', 'standalone'), { recursive: true, force: true });
  copyIfExists(path.join(repoRoot, 'apps', 'web', 'public'), path.join(stage, 'web', 'public'));
  writeFileSync(path.join(stage, 'web', 'server.js'), WEB_SERVER_LAUNCHER);
  for (const dir of [apiStage, workerStage, webStage]) removeNonRuntimeFiles(path.join(dir, 'node_modules'));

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
    path.join(stage, 'api', 'node_modules', '@my-day', 'types', 'dist', 'index.js'),
    path.join(stage, 'api', 'node_modules', '@prisma', 'engines', 'query_engine-windows.dll.node'),
    path.join(stage, 'api', 'node_modules', '@prisma', 'engines', 'schema-engine-windows.exe'),
    path.join(stage, 'web', 'server.js'),
    path.join(stage, 'web', '.next', 'BUILD_ID'),
    path.join(stage, 'web', 'next.config.mjs'),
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
