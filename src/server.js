import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootstrap } from '@mercuryworkshop/proxy-bootstrap';
import { server as wisp, logging } from '@mercuryworkshop/wisp-js/server';
import { createForwardProxy } from './forward-proxy.js';
import { resolvePublic } from './network.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const appPort = Number(process.env.PORT || 8080);
const forwardPort = Number(process.env.FORWARD_PORT || 3128);
const host = process.env.HOST || '127.0.0.1';
const credential = process.env.PROXY_CREDENTIAL;
const activeByIp = new Map();

logging.set_level(logging.ERROR);
Object.assign(wisp.options, {
  allow_udp_streams: false,
  allow_direct_ip: true,
  allow_private_ips: false,
  allow_loopback_ips: false,
  hostname_blacklist: [/(?:^|:)ffff:/i],
  port_whitelist: [80, 443, 8080, 8443],
  stream_limit_total: 32,
  dns_method: resolvePublic,
  parse_real_ip: false
});

const proxy = await bootstrap({ transport: 'libcurl' });
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/credits', ['credits.html', 'text/html; charset=utf-8']]
]);

const app = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (proxy.routeRequest(req, res)) return;
  const entry = staticFiles.get(pathname);
  if (!entry || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const body = await fs.readFile(path.join(root, entry[0]));
    res.writeHead(200, {
      'content-type': entry[1],
      'content-length': body.length,
      'cache-control': pathname === '/' ? 'no-store' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(500);
    res.end('Server error');
  }
});

app.on('upgrade', (req, socket, head) => {
  try {
    const origin = new URL(req.headers.origin || '');
    if (origin.host !== req.headers.host || !req.url.startsWith('/wisp/')) {
      socket.destroy();
      return;
    }
    const forwarded = req.socket.remoteAddress === '127.0.0.1' || req.socket.remoteAddress === '::1'
      ? req.headers['x-forwarded-for']?.split(',')[0]?.trim() : undefined;
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    const count = activeByIp.get(ip) || 0;
    if (count >= 8 || activeByIp.size >= 300) {
      socket.destroy();
      return;
    }
    activeByIp.set(ip, count + 1);
    socket.once('close', () => {
      const next = (activeByIp.get(ip) || 1) - 1;
      if (next <= 0) activeByIp.delete(ip);
      else activeByIp.set(ip, next);
    });
    if (!proxy.routeUpgrade(req, socket, head)) socket.destroy();
  } catch {
    socket.destroy();
  }
});

app.headersTimeout = 15000;
app.requestTimeout = 30000;
app.listen(appPort, host, () => console.log(`Web proxy listening on ${host}:${appPort}`));

let forward;
if (credential) {
  forward = createForwardProxy({ credential });
  forward.listen(forwardPort, '127.0.0.1', () =>
    console.log(`Private HTTP proxy listening on 127.0.0.1:${forwardPort}`));
} else {
  console.log('Private HTTP proxy disabled: set PROXY_CREDENTIAL to enable it');
}

function stop() {
  app.close();
  forward?.close();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
