// Starts a built copy of My Day with a new, empty demo database. Stop it with Ctrl+C.
// Usage: node scripts/serve.mjs <folder of a clean, built copy of the repository>
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The app shows its time zone: the demo pretends to be in London.
process.env.TZ = "Europe/London";
const app = path.resolve(process.argv[2]);
const work = path.join(path.dirname(fileURLToPath(import.meta.url)), "../recordings");
mkdirSync(work, { recursive: true });
const file = path.join(work, "demo.db");
for (const end of ["", "-journal", "-wal", "-shm"]) rmSync(file + end, { force: true });
rmSync(path.join(work, "clock.txt"), { force: true });
const env = {
  ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", DATABASE_URL: `file:${file.split(path.sep).join("/")}`,
  API_HOST: "127.0.0.1", API_PORT: "3001", APP_URL: "http://localhost:3100", WEB_ORIGIN: "http://localhost:3100", COOKIE_SECURE: "false",
  CSRF_SECRET: randomBytes(32).toString("hex"), TWO_FACTOR_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  RATE_LIMIT_MAX: "100000", FEATURE_INTEGRATIONS: "false", SMTP_HOST: "",
};
const node = (args, cwd) => spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "ignore", "inherit"] });
execFileSync(process.execPath, [path.join(app, "node_modules/prisma/build/index.js"), "migrate", "deploy", "--schema", "prisma/desktop/schema.prisma"], { cwd: app, env, stdio: "ignore" });
const running = [node(["--require", path.join(work, "../scripts/demo-clock.cjs"), "dist/main.js"], path.join(app, "apps/api")), node(["node_modules/next/dist/bin/next", "start", "-p", "3100", "-H", "127.0.0.1"], path.join(app, "apps/web"))];
process.on("exit", () => running.forEach((p) => p.kill()));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit());
for (let i = 0; ; i++) {
  if (await fetch("http://localhost:3100/api/health").then((r) => r.ok, () => false)) break;
  if (i > 60) throw new Error("My Day did not start");
  await new Promise((r) => setTimeout(r, 500));
}
execFileSync(process.execPath, [path.join(work, "../scripts/seed.mjs"), work], { stdio: "inherit" });
console.log("ready on http://localhost:3100");
