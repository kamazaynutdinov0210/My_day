import { existsSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { RuntimeLayout } from './runtime';

function stagedLayout(serverRoot: string, packaged: boolean): RuntimeLayout {
  const bundledNode = path.join(serverRoot, 'runtime', 'node.exe');
  const hasBundledNode = existsSync(bundledNode);
  return {
    packaged,
    nodePath: hasBundledNode ? bundledNode : packaged ? process.execPath : 'node',
    runAsNode: !hasBundledNode && packaged,
    apiEntry: path.join(serverRoot, 'api', 'dist', 'main.js'),
    apiCwd: path.join(serverRoot, 'api'),
    webEntry: path.join(serverRoot, 'web', 'server.js'),
    webCwd: path.join(serverRoot, 'web'),
    workerEntry: path.join(serverRoot, 'workers', 'reminders', 'dist', 'index.js'),
    workerCwd: path.join(serverRoot, 'workers', 'reminders'),
    prismaCli: path.join(serverRoot, 'api', 'node_modules', 'prisma', 'build', 'index.js'),
    prismaSchema: path.join(serverRoot, 'prisma', 'desktop', 'schema.prisma'),
    prismaMigrations: path.join(serverRoot, 'prisma', 'desktop', 'migrations'),
  };
}

export function resolveRuntimeLayout(): RuntimeLayout {
  if (app.isPackaged) {
    return stagedLayout(path.join(process.resourcesPath, 'server'), true);
  }
  const stage = path.join(__dirname, '..', 'resources-stage');
  if (existsSync(path.join(stage, 'api', 'dist', 'main.js'))) {
    return stagedLayout(stage, false);
  }
  // Development: run the workspace build outputs directly.
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const bundledNode = path.join(stage, 'runtime', 'node.exe');
  return {
    packaged: false,
    nodePath: existsSync(bundledNode) ? bundledNode : 'node',
    runAsNode: false,
    apiEntry: path.join(repoRoot, 'apps', 'api', 'dist', 'main.js'),
    apiCwd: path.join(repoRoot, 'apps', 'api'),
    webEntry: path.join(repoRoot, 'apps', 'web', '.next', 'standalone', 'server.js'),
    webCwd: path.join(repoRoot, 'apps', 'web', '.next', 'standalone'),
    workerEntry: path.join(repoRoot, 'workers', 'reminders', 'dist', 'index.js'),
    workerCwd: path.join(repoRoot, 'workers', 'reminders'),
    prismaCli: path.join(repoRoot, 'node_modules', 'prisma', 'build', 'index.js'),
    prismaSchema: path.join(repoRoot, 'prisma', 'desktop', 'schema.prisma'),
    prismaMigrations: path.join(repoRoot, 'prisma', 'desktop', 'migrations'),
  };
}
