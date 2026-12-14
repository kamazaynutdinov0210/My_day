#!/usr/bin/env node
/**
 * One-time data migration: server PostgreSQL database -> desktop SQLite.
 *
 * Usage:
 *   node scripts/migrate-postgres-to-sqlite.mjs --target <path/to/myday.db>
 *       [--source postgresql://...] [--keep-export <path>]
 *
 * What it does:
 *   1. Exports every model from the PostgreSQL source (read-only) via the
 *      workspace Prisma client (must be the PostgreSQL-generated client).
 *   2. Temporarily regenerates the Prisma client from
 *      prisma/desktop/schema.prisma (SQLite).
 *   3. Runs `prisma migrate deploy` for the desktop schema on the target.
 *   4. Imports rows in foreign-key topological order, preserving ids,
 *      timestamps and relationships. Json / scalar-list fields are encoded
 *      as JSON text to match the desktop schema (see sqlite-compat.ts).
 *   5. Verifies per-model row counts source vs destination and prints a
 *      migration report. The PostgreSQL client is restored afterwards.
 *
 * Safety:
 *   - Refuses to run if the target SQLite file already exists and is
 *     non-empty (never overwrites existing local data).
 *   - Never writes to the source database.
 *   - The temporary export file (full user data) is deleted on success.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mode = args[0] && !args[0].startsWith('--') ? args[0] : 'all';

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

function parseDotEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

/** Parse PG schema: models, column field types, and FK dependencies per model. */
function parseSchemaModels(schemaText) {
  const enumNames = new Set([...schemaText.matchAll(/^enum\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  const modelNames = new Set([...schemaText.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  const SCALAR_TYPES = new Set(['DateTime', 'String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'Bytes']);
  const models = [];
  const modelRe = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  let match;
  while ((match = modelRe.exec(schemaText)) !== null) {
    const [, name, body] = match;
    const fields = [];
    const dependsOn = new Set();
    let selfFk = null;
    for (const rawLine of body.split('\n')) {
      const line = rawLine.replace(/\/\/.*$/, '').trim();
      if (!line || line.startsWith('@')) continue;
      const fm = line.match(/^(\w+)\s+([\w[\]?]+)(?:\s+.*)?$/);
      if (!fm) continue;
      const [, fieldName, fieldType] = fm;
      const isList = fieldType.endsWith('[]');
      const base = fieldType.replace(/\[\]$/, '').replace(/\?$/, '');

      if (isList) {
        if (modelNames.has(base)) continue; // virtual back-relation (e.g. `tasks Task[]`) — no column
        fields.push({ name: fieldName, kind: 'list', type: base });
      } else if (base === 'Json') {
        fields.push({ name: fieldName, kind: 'json', type: 'Json' });
      } else if (modelNames.has(base)) {
        // Relation field: `x ModelName @relation(fields: [fk], ...)`
        const fk = line.match(/fields:\s*\[\s*(\w+)\s*\]/);
        if (fk) {
          dependsOn.add(base);
          if (base === name) selfFk = fk[1];
        }
      } else if (enumNames.has(base)) {
        // Enums become String columns in SQLite; the value is copied verbatim.
        fields.push({ name: fieldName, kind: 'scalar', type: 'String' });
      } else if (SCALAR_TYPES.has(base)) {
        fields.push({ name: fieldName, kind: 'scalar', type: base });
      } else {
        throw new Error(`Unrecognized field type "${fieldType}" on ${name}.${fieldName}`);
      }
    }
    models.push({ name, fields, dependsOn: [...dependsOn], selfFk });
  }
  return models;
}

/** Topological order (parents before children); self-references handled per-row. */
function topoOrder(models) {
  const byName = new Map(models.map((m) => [m.name, m]));
  const ordered = [];
  const seen = new Set();
  const visiting = new Set();
  function visit(model) {
    if (seen.has(model.name)) return;
    if (visiting.has(model.name)) throw new Error(`Circular model dependency involving ${model.name}`);
    visiting.add(model.name);
    for (const dep of model.dependsOn) {
      if (dep === model.name) continue;
      const depModel = byName.get(dep);
      if (depModel) visit(depModel);
    }
    visiting.delete(model.name);
    seen.add(model.name);
    ordered.push(model);
  }
  for (const m of models) visit(m);
  return ordered;
}

function delegateName(modelName) {
  return modelName.charAt(0).toLowerCase() + modelName.slice(1);
}

function serializeValue(value, field) {
  if (value === null || value === undefined) return null;
  if (field.kind === 'json' || field.kind === 'list') return { __json: value };
  if (value instanceof Date) return { __date: value.toISOString() };
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) return { __bytes: value.toString('base64') };
  return value;
}

function reviveValue(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (typeof value.__date === 'string') return new Date(value.__date);
    if (typeof value.__bytes === 'string') return Buffer.from(value.__bytes, 'base64');
    if ('__json' in value) return JSON.stringify(value.__json);
  }
  return value;
}

/** Order self-referential rows so parents come before children. */
function sortSelfReferential(rows, model) {
  const fkName = model.selfFk;
  if (!fkName) return rows;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = [];
  const placed = new Set();
  function place(row, chain) {
    if (placed.has(row.id)) return;
    if (chain.has(row.id)) throw new Error(`Circular self-reference in ${model.name} at ${row.id}`);
    chain.add(row.id);
    const parentId = row[fkName];
    if (typeof parentId === 'string' && byId.has(parentId)) place(byId.get(parentId), chain);
    chain.delete(row.id);
    placed.add(row.id);
    out.push(row);
  }
  for (const row of rows) place(row, new Set());
  return out;
}

async function runExport(sourceUrl, exportFile) {
  if (!/^postgres(ql)?:\/\//.test(sourceUrl)) {
    throw new Error('Source URL must be a PostgreSQL URL (the exported Prisma client must be the PostgreSQL one; run `pnpm db:generate` first).');
  }
  process.env.DATABASE_URL = sourceUrl;
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  const schemaText = readFileSync(path.join(repoRoot, 'prisma', 'schema.prisma'), 'utf8');
  const models = parseSchemaModels(schemaText);
  const data = {};
  const counts = {};
  try {
    for (const model of models) {
      const delegate = prisma[delegateName(model.name)];
      if (!delegate?.findMany) throw new Error(`No Prisma delegate for model ${model.name}`);
      const rows = await delegate.findMany();
      data[model.name] = rows.map((row) => {
        const out = {};
        for (const field of model.fields) out[field.name] = serializeValue(row[field.name], field);
        return out;
      });
      counts[model.name] = rows.length;
    }
  } finally {
    await prisma.$disconnect();
  }
  writeFileSync(exportFile, JSON.stringify({ exportedAt: new Date().toISOString(), counts, data }));
  return counts;
}

async function runImport(exportFile, targetFile) {
  const targetUrl = `file:${targetFile.replace(/\\/g, '/')}`;
  process.env.DATABASE_URL = targetUrl;
  // Apply desktop migrations with the workspace Prisma CLI.
  execFileSync(
    process.execPath,
    [path.join(repoRoot, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', path.join(repoRoot, 'prisma', 'desktop', 'schema.prisma')],
    { cwd: repoRoot, env: process.env, stdio: 'inherit' },
  );
  const payload = JSON.parse(readFileSync(exportFile, 'utf8'));
  const schemaText = readFileSync(path.join(repoRoot, 'prisma', 'schema.prisma'), 'utf8');
  const models = parseSchemaModels(schemaText);
  const ordered = topoOrder(models);
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  const report = [];
  try {
    for (const model of ordered) {
      const rawRows = payload.data[model.name] ?? [];
      const rows = sortSelfReferential(rawRows, model).map((row) => {
        const out = {};
        for (const [key, value] of Object.entries(row)) out[key] = reviveValue(value);
        return out;
      });
      const delegate = prisma[delegateName(model.name)];
      const BATCH = 200;
      // The target is a freshly migrated SQLite database, and SQLite's Prisma
      // connector does not support `skipDuplicates`. Plain createMany is
      // correct here; a duplicate would indicate a logic error, not data to
      // silently ignore.
      for (let i = 0; i < rows.length; i += BATCH) {
        await delegate.createMany({ data: rows.slice(i, i + BATCH) });
      }
      const count = await delegate.count();
      report.push({ model: model.name, source: payload.counts[model.name] ?? 0, target: count });
    }
  } finally {
    await prisma.$disconnect();
  }
  return report;
}

function runPhase(phase, extraArgs, env) {
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), phase, ...extraArgs], {
    cwd: repoRoot,
    env: { ...process.env, ...env },
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`Phase "${phase}" failed with exit code ${result.status}`);
}

async function main() {
  if (mode === 'export') {
    const exportFile = args[1];
    const sourceUrl = process.env.SOURCE_DATABASE_URL ?? parseDotEnv(path.join(repoRoot, '.env')).DATABASE_URL;
    if (!exportFile || !sourceUrl) throw new Error('Usage: migrate-postgres-to-sqlite.mjs export <export.json> (SOURCE_DATABASE_URL or .env DATABASE_URL required)');
    const counts = await runExport(sourceUrl, exportFile);
    console.log('Export counts:', JSON.stringify(counts));
    return;
  }
  if (mode === 'import') {
    const exportFile = args[1];
    const targetFile = args[2];
    if (!exportFile || !targetFile) throw new Error('Usage: migrate-postgres-to-sqlite.mjs import <export.json> <target.db>');
    const report = await runImport(exportFile, path.resolve(targetFile));
    for (const r of report) console.log(`${r.model}: source=${r.source} target=${r.target} ${r.source === r.target ? 'OK' : 'MISMATCH'}`);
    if (report.some((r) => r.source !== r.target)) process.exitCode = 1;
    return;
  }

  // Full orchestration.
  const targetArg = argValue('--target');
  if (!targetArg) throw new Error('Usage: node scripts/migrate-postgres-to-sqlite.mjs --target <path/to/myday.db> [--source postgresql://...] [--keep-export <path>]');
  const targetFile = path.resolve(targetArg);
  if (existsSync(targetFile) && statSync(targetFile).size > 0) {
    throw new Error(`Target ${targetFile} already exists and is non-empty. Refusing to overwrite existing data; choose a new/empty file.`);
  }
  const dotEnv = parseDotEnv(path.join(repoRoot, '.env'));
  const sourceUrl = argValue('--source') ?? process.env.SOURCE_DATABASE_URL ?? dotEnv.DATABASE_URL;
  if (!sourceUrl) throw new Error('No PostgreSQL source URL: pass --source or set DATABASE_URL in .env.');
  const keepExport = argValue('--keep-export');
  const exportFile = keepExport ? path.resolve(keepExport) : path.join(tmpdir(), `myday-export-${Date.now()}.json`);
  let sqliteClientSwapped = false;
  try {
    console.log('--- Phase 1/3: export from PostgreSQL (read-only)');
    runPhase('export', [exportFile], { SOURCE_DATABASE_URL: sourceUrl });
    console.log('--- Phase 2/3: generate SQLite Prisma client + migrate deploy + import');
    execFileSync('pnpm', ['exec', 'prisma', 'generate', '--schema', 'prisma/desktop/schema.prisma'], { cwd: repoRoot, stdio: 'inherit', shell: process.platform === 'win32' });
    sqliteClientSwapped = true;
    runPhase('import', [exportFile, targetFile], {});
  } finally {
    if (sqliteClientSwapped) {
      console.log('--- Phase 3/3: restore PostgreSQL Prisma client');
      try {
        execFileSync('pnpm', ['exec', 'prisma', 'generate', '--schema', 'prisma/schema.prisma'], { cwd: repoRoot, stdio: 'inherit', shell: process.platform === 'win32' });
      } catch {
        console.warn('WARNING: restore `pnpm db:generate` manually.');
      }
    }
    if (!keepExport && existsSync(exportFile)) rmSync(exportFile, { force: true });
  }
  console.log(`Migration complete. Target: ${targetFile}`);
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
