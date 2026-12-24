// Run from apps/api: node ../../rust/trust-proxy-rs/probes/express-trust-proxy.cjs "$(node -p "require('path').dirname(require.resolve('@nestjs/platform-express/package.json'))")" ../../rust/trust-proxy-rs/cases.jsonl
// For every value parseTrustProxy accepted in the recording, ask Express (as the API loads it)
// whether `app.set('trust proxy', v)` compiles, and what req.ip is for a fixed XFF chain.
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.join(process.argv[2], 'package.json'));
const express = req('express');
const fs = require('node:fs');
const cases = fs.readFileSync(process.argv[3], 'utf8').trim().split('\n').map(JSON.parse).filter((c) => 'ok' in c);
const seen = new Set(); const out = {};
console.log('express', req('express/package.json').version, 'proxy-addr', req(req.resolve('proxy-addr/package.json', { paths: [path.dirname(req.resolve('express'))] })).version);
for (const c of cases) {
  const v = c.ok; const k = JSON.stringify(v); if (seen.has(k)) continue; seen.add(k);
  const app = express();
  try { app.set('trust proxy', v); } catch (e) { console.log('THROWS', k, e.message); continue; }
  const fn = app.get('trust proxy fn');
  const r = Object.create(express.request); r.app = app;
  r.headers = { 'x-forwarded-for': '203.0.113.9, 10.1.2.3, 192.168.0.5' };
  r.socket = r.connection = { remoteAddress: '127.0.0.1' };
  out[k] = [r.ip, r.ips.join('|')];
}
for (const [k, v] of Object.entries(out)) console.log(k, '=>', v[0], v[1]);
