import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isForeignApiOrigin, startLocalProxy, type LocalProxy } from '../src/local-proxy';

interface SeenRequest {
  url: string;
  headers: Record<string, string | string[] | undefined>;
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

function listenOnEphemeral(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

async function freePort(): Promise<number> {
  const probe = createServer();
  const port = await listenOnEphemeral(probe);
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

function getThroughProxy(
  port: number,
  pathName: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: pathName, method: 'GET', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function startFakeUpstreamAndProxy(): Promise<{ proxy: LocalProxy; seen: SeenRequest[] }> {
  const seen: SeenRequest[] = [];
  const upstream = createServer((req, res) => {
    seen.push({ url: req.url ?? '', headers: req.headers });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { status: 'ok' } }));
  });
  const apiPort = await listenOnEphemeral(upstream);
  cleanups.push(() => new Promise<void>((resolve) => upstream.close(() => resolve())));

  const proxy = await startLocalProxy({
    apiPort,
    webPort: apiPort,
    proxyPort: await freePort(),
    token: 'test-local-token',
  });
  cleanups.push(() => proxy.close());
  return { proxy, seen };
}

describe('isForeignApiOrigin (F-D4)', () => {
  const origin = 'http://127.0.0.1:54321';
  it('allows missing and exact origins, rejects foreign ones', () => {
    expect(isForeignApiOrigin(undefined, origin)).toBe(false);
    expect(isForeignApiOrigin(origin, origin)).toBe(false);
    expect(isForeignApiOrigin('https://evil.example', origin)).toBe(true);
    expect(isForeignApiOrigin('http://127.0.0.1:9999', origin)).toBe(true);
    expect(isForeignApiOrigin('null', origin)).toBe(true);
  });
});

describe('local proxy forwarding (F-D4)', () => {
  it('overwrites a spoofed client X-Forwarded-For with the real loopback peer', async () => {
    const { proxy, seen } = await startFakeUpstreamAndProxy();
    const res = await getThroughProxy(proxy.port, '/api/health', {
      'x-forwarded-for': '1.2.3.4, 5.6.7.8',
      origin: proxy.origin,
    });
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].headers['x-forwarded-for']).toBe('127.0.0.1');
    expect(seen[0].headers['x-myday-local-token']).toBe('test-local-token');
  });

  it('rejects /api requests carrying a foreign Origin before reaching the API', async () => {
    const { proxy, seen } = await startFakeUpstreamAndProxy();
    const res = await getThroughProxy(proxy.port, '/api/users/me', {
      origin: 'https://evil.example',
    });
    expect(res.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('allows /api requests with no Origin (health checks, non-browser callers)', async () => {
    const { proxy, seen } = await startFakeUpstreamAndProxy();
    const res = await getThroughProxy(proxy.port, '/api/health', {});
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
  });
});
