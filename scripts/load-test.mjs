#!/usr/bin/env node
/**
 * Minimal load smoke test (V2-15). Zero dependencies: Node >= 18 global fetch.
 *
 * Usage:
 *   node scripts/load-test.mjs [--requests 200] [--concurrency 10] [--base-url http://localhost:3000]
 *
 * Env:
 *   BASE_URL         default http://localhost:3000 (web app; /api is proxied to the API)
 *   SESSION_COOKIE   optional `my_day_session=…` (or __Host-…) value; when set,
 *                    authenticated endpoints (search, tasks) are exercised too.
 *
 * Exits non-zero when any request fails or the error rate exceeds 1%.
 * This is a smoke/percentile harness, not a substitute for a k6 run against
 * production-sized data — see docs/deployment/DEPLOYMENT_GUIDE.md.
 */

const args = process.argv.slice(2);
function arg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const totalRequests = Number(arg("--requests", process.env.LOAD_REQUESTS ?? 200));
const concurrency = Math.max(1, Number(arg("--concurrency", process.env.LOAD_CONCURRENCY ?? 10)));
const baseUrl = (arg("--base-url", process.env.BASE_URL ?? "http://localhost:3000")).replace(/\/$/, "");

const paths = ["/api/health"];
if (process.env.SESSION_COOKIE) {
  paths.push("/api/search?q=load", "/api/tasks?limit=20");
}

const headers = {};
if (process.env.SESSION_COOKIE) {
  const cookie = process.env.SESSION_COOKIE;
  headers.cookie = cookie.includes("=") ? cookie : `my_day_session=${cookie}`;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function runOnce(i) {
  const path = paths[i % paths.length];
  const started = performance.now();
  try {
    const res = await fetch(`${baseUrl}${path}`, { headers });
    await res.arrayBuffer();
    return { ms: performance.now() - started, ok: res.status < 500, status: res.status };
  } catch {
    return { ms: performance.now() - started, ok: false, status: 0 };
  }
}

async function main() {
  console.log(`load-test: ${totalRequests} requests, concurrency ${concurrency}, base ${baseUrl}`);
  console.log(`endpoints: ${paths.join(", ")}`);
  const results = [];
  let next = 0;
  const startedAll = performance.now();

  async function worker() {
    while (next < totalRequests) {
      const i = next;
      next += 1;
      results.push(await runOnce(i));
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (performance.now() - startedAll) / 1000;

  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const failures = results.filter((r) => !r.ok);
  const errorRate = failures.length / results.length;

  console.log(`elapsed: ${elapsedSec.toFixed(2)}s  throughput: ${(results.length / elapsedSec).toFixed(1)} req/s`);
  console.log(
    `latency ms: p50=${percentile(latencies, 50).toFixed(1)} p95=${percentile(latencies, 95).toFixed(1)} p99=${percentile(latencies, 99).toFixed(1)} max=${latencies[latencies.length - 1]?.toFixed(1) ?? 0}`,
  );
  console.log(`errors: ${failures.length}/${results.length} (${(errorRate * 100).toFixed(2)}%)`);

  if (results.length === 0 || errorRate > 0.01) {
    process.exit(1);
  }
}

await main();
