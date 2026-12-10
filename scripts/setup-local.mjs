/**
 * scripts/setup-local.mjs
 *
 * First-run setup for BOTH local-run options:
 *   Option A — local database:  `pnpm db:up` (Postgres in Docker), then this script.
 *   Option B — cloud database:  set DATABASE_URL in .env to a hosted Postgres
 *              (Neon / Supabase / Railway / …), then this script. No Docker needed.
 *
 * What it does:
 *   1. Creates .env from .env.example if missing.
 *   2. Replaces a missing/placeholder CSRF_SECRET with a random 64-char hex secret.
 *   3. Waits (TCP, up to ~30s) for the database in DATABASE_URL to accept connections.
 *   4. Applies all migrations with `prisma migrate deploy`.
 *
 * It never creates fake users/data (see prisma/seed.ts); after setup, register
 * at http://localhost:3000 and run `pnpm dev`.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
const examplePath = join(root, ".env.example");

function readEnv() {
  const raw = readFileSync(envPath, "utf8");
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) map.set(m[1], m[2]);
  }
  return { raw, map };
}

function setEnvValue(raw, key, value) {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(raw)) return raw.replace(re, `${key}=${value}`);
  return `${raw.replace(/\s*$/, "")}\n${key}=${value}\n`;
}

function dbTarget(databaseUrl) {
  try {
    const u = new URL(databaseUrl);
    return { host: u.hostname, port: Number(u.port || 5432), cloud: !["localhost", "127.0.0.1", "postgres"].includes(u.hostname) };
  } catch {
    return null;
  }
}

function canConnect(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function waitForDb(target) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (await canConnect(target.host, target.port)) return true;
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

function runPnpmExec(args) {
  return new Promise((resolve, reject) => {
    const bin = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
    // On Windows, spawning a .cmd shim requires a shell (Node >= 20 throws EINVAL
    // otherwise). Pass a single pre-joined command string to avoid DEP0190;
    // all args here are fixed literals, never user input.
    const child =
      process.platform === "win32"
        ? spawn(`${bin} exec ${args.join(" ")}`, { cwd: root, stdio: "inherit", shell: true })
        : spawn(bin, ["exec", ...args], { cwd: root, stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(`prisma exited with code ${code}`))));
  });
}

async function main() {
  if (!existsSync(envPath)) {
    if (!existsSync(examplePath)) throw new Error(".env.example not found — cannot bootstrap .env");
    writeFileSync(envPath, readFileSync(examplePath, "utf8"));
    console.log("[setup] Created .env from .env.example");
  }

  let { raw, map } = readEnv();
  const secret = map.get("CSRF_SECRET") ?? "";
  if (!secret || secret === "replace-with-random-32-char-string") {
    raw = setEnvValue(raw, "CSRF_SECRET", randomBytes(32).toString("hex"));
    writeFileSync(envPath, raw);
    console.log("[setup] Generated CSRF_SECRET in .env");
    ({ map } = readEnv());
  }

  const databaseUrl = map.get("DATABASE_URL") ?? "";
  const target = dbTarget(databaseUrl);
  if (!target) {
    throw new Error("DATABASE_URL is missing or invalid in .env — see .env.example (Option A: local Docker DB, Option B: cloud DB).");
  }

  console.log(`[setup] Database: ${target.host}:${target.port}${target.cloud ? " (cloud)" : " (local)"}`);
  const up = await waitForDb(target);
  if (!up) {
    if (target.cloud) {
      console.error("[setup] Cannot reach the cloud database. Check DATABASE_URL in .env (host, port, password, ?sslmode=require if needed).");
    } else {
      console.error("[setup] Cannot reach a local database. Start one with `pnpm db:up` (Docker), or set DATABASE_URL to a cloud Postgres (Neon/Supabase) and re-run `pnpm db:setup`.");
    }
    process.exit(1);
  }

  console.log("[setup] Applying migrations (prisma migrate deploy)…");
  await runPnpmExec(["prisma", "migrate", "deploy", "--schema", "prisma/schema.prisma"]);

  console.log("[setup] Done. Start the app with:  pnpm dev");
  console.log("[setup] Then open http://localhost:3000 and register an account.");
}

main().catch((err) => {
  console.error(`[setup] Failed: ${err.message}`);
  process.exit(1);
});
