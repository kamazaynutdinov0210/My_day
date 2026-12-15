import { createServer, request, type Server } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Loopback reverse proxy presented to the renderer as the only origin.
 *
 * `/api/*` is forwarded to the local Nest API (with the per-session desktop
 * token), everything else to the local Next.js server. This keeps the sid/
 * CSRF cookie flow and the API's Origin checks working exactly like the
 * hosted deployment, while both backends stay bound to 127.0.0.1 on
 * ephemeral ports chosen at startup.
 */
export interface LocalProxy {
  port: number;
  origin: string;
  server: Server;
  close: () => Promise<void>;
}

/**
 * F-D4: true when an /api request carries an Origin that is not the proxy
 * origin itself. Requests with no Origin (the renderer's own fetches and
 * same-process health checks) are allowed; a *foreign* Origin means some
 * other local web page is trying to drive the authenticated API through
 * this loopback port.
 */
export function isForeignApiOrigin(
  originHeader: string | string[] | undefined,
  proxyOrigin: string,
): boolean {
  if (!originHeader) return false;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  return origin !== proxyOrigin;
}

export async function startLocalProxy(opts: {
  apiPort: number;
  webPort: number;
  proxyPort: number;
  token: string;
}): Promise<LocalProxy> {
  const proxyOrigin = `http://127.0.0.1:${opts.proxyPort}`;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    // F-D4: a foreign Origin on /api means another local web page, not the
    // app renderer — refuse before touching the token-authenticated API.
    if (isApi && isForeignApiOrigin(req.headers.origin, proxyOrigin)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Forbidden origin' }));
      return;
    }
    const targetPort = isApi ? opts.apiPort : opts.webPort;
    const headers: Record<string, string | string[] | undefined> = {
      ...req.headers,
      // The API compares Origin against Host/APP_URL; presenting the public
      // proxy host keeps that check identical to the hosted deployment.
      host: isApi ? `127.0.0.1:${opts.proxyPort}` : `127.0.0.1:${targetPort}`,
    };
    if (isApi) {
      headers['x-myday-local-token'] = opts.token;
      headers['x-forwarded-host'] = req.headers.host ?? '';
      headers['x-forwarded-proto'] = 'http';
      // F-D4: never preserve a client-supplied X-Forwarded-For prefix. The
      // API runs with TRUST_PROXY=1, so a preserved spoofed entry would let
      // the renderer forge req.ip and dodge IP-based throttling buckets.
      // The only forwarded address is the actual loopback peer.
      delete headers['x-forwarded-for'];
      headers['x-forwarded-for'] = req.socket.remoteAddress ?? '';
    }
    const proxyReq = request(
      {
        host: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: url.pathname + url.search,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' });
      }
      res.end(JSON.stringify({ success: false, message: `Local service unavailable (${err.message})` }));
    });
    req.pipe(proxyReq);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.proxyPort, '127.0.0.1', () => resolve());
  });
  return {
    port: opts.proxyPort,
    origin: proxyOrigin,
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
