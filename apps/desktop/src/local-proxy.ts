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

export async function startLocalProxy(opts: {
  apiPort: number;
  webPort: number;
  proxyPort: number;
  token: string;
}): Promise<LocalProxy> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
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
      const prior = req.headers['x-forwarded-for'];
      headers['x-forwarded-for'] =
        typeof prior === 'string' && prior ? `${prior}, ${req.socket.remoteAddress ?? ''}` : req.socket.remoteAddress ?? '';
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
    origin: `http://127.0.0.1:${opts.proxyPort}`,
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
