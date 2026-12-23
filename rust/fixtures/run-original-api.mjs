#!/usr/bin/env node
/* Runs the ORIGINAL bundled NestJS API against the fresh copy of the SQLite
 * fixture DB in the current working directory (the recorder's fresh folder).
 * Reference only; removed when the Rust app is lifted. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const bundleApi = path.join(repo, 'apps', 'desktop', 'dist-new-portable', 'win-unpacked', 'resources', 'server', 'api');
const dbCandidates = [
  path.join(process.cwd(), 'rust', 'fixtures', 'data', 'myday.db'),
  path.join(process.cwd(), 'myday.db'),
];
const dbFile = dbCandidates.find((p) => fs.existsSync(p)) ?? dbCandidates[0];

process.env.DATABASE_URL = 'file:' + dbFile.replace(/\\/g, '/');
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.API_HOST = '127.0.0.1';
process.env.API_PORT = process.env.PORT || process.env.API_PORT || '3001';
process.env.CSRF_SECRET = '0123456789abcdef0123456789abcdef';
process.env.TWO_FACTOR_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'http://localhost:3000';
process.env.WEB_ORIGIN = 'http://localhost:3000';
process.env.TRUST_PROXY = '1';
process.env.COOKIE_SECURE = 'false';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
process.env.GOOGLE_CLIENT_ID = '';
process.env.SMTP_HOST = '';

const require = createRequire(import.meta.url);
require(path.join(bundleApi, 'dist', 'main.js'));
