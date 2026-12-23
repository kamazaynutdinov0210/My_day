// Preload for `trace.mjs`: runs the real `workers/analytics/src/index.ts` unchanged, with
//   - `@prisma/client` resolved from the bundled desktop API (the SQLite client; the worker's own
//     generated client is the PostgreSQL one), dir in ANALYTICS_TRACE_API;
//   - `Date` frozen at FAKE_NOW (epoch ms) for `new Date()` and `Date.now()`;
//   - the process ending after the first snapshot logs its result (instead of the 24 h interval).
'use strict';
const Module = require('node:module');

const clientPath = require.resolve('@prisma/client', { paths: [process.env.ANALYTICS_TRACE_API] });
const resolve = Module._resolveFilename;
Module._resolveFilename = function resolveFilename(request, ...rest) {
  return request === '@prisma/client' ? clientPath : resolve.call(this, request, ...rest);
};

const NOW = Number(process.env.FAKE_NOW);
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(NOW);
    else super(...args);
  }
  static now() {
    return NOW;
  }
}
globalThis.Date = FakeDate;

const finish = () => setImmediate(() => process.exit(0));
const log = console.log;
const error = console.error;
console.log = (...args) => {
  log(...args);
  if (String(args[0]).startsWith('[analytics-worker] Snapshotted')) finish();
};
console.error = (...args) => {
  error(...args);
  if (String(args[0]).startsWith('[analytics-worker] Snapshot failed')) finish();
};
