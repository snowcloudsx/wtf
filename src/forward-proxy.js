import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { resolvePublic, validatePort } from './network.js';

export function verifyProxyAuth(header, credential) {
  if (!credential || !header?.startsWith('Basic ')) return false;
  let supplied;
  try { supplied = Buffer.from(header.slice(6), 'base64').toString('utf8'); }
  catch { return false; }
  const colon = supplied.indexOf(':');
  if (colon < 1) return false;
  const [user, salt, expected] = credential.split(':');
  if (!user || !salt || !expected || supplied.slice(0, colon) !== user) return false;
  const actual = crypto.scryptSync(supplied.slice(colon + 1), salt, 32);
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && crypto.timingSafeEqual(actual, target);
}

function reject(res, status, message) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    ...(status === 407 ? { 'proxy-authenticate': 'Basic realm="Bleak private proxy"' } : {})
  });
  res.end(message);
}

export function createForwardProxy({ credential }) {
  let validAuthorizationDigest;
  function authorized(header) {
    if (!header?.startsWith('Basic ')) return false;
    const digest = crypto.createHash('sha256').update(header).digest();
    if (validAuthorizationDigest && crypto.timingSafeEqual(digest, validAuthorizationDigest)) return true;
    if (!verifyProxyAuth(header, credential)) return false;
    validAuthorizationDigest = digest;
    return true;
  }

  const server = http.createServer(async (req, res) => {
    if (!authorized(req.headers['proxy-authorization'])) {
      reject(res, 407, 'Proxy authentication required');
      return;
    }
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'http:') throw new Error('Only HTTP URLs are supported here');
      const port = validatePort(url.port || 80);
      const address = await resolvePublic(url.hostname);
      const headers = { ...req.headers, host: url.host };
      delete headers['proxy-authorization'];
      delete headers['proxy-connection'];
      const upstream = http.request({ host: address, port, method: req.method,
        path: `${url.pathname}${url.search}`, headers, timeout: 30000 }, response => {
        res.writeHead(response.statusCode || 502, response.headers);
        response.pipe(res);
      });
      upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout')));
      upstream.on('error', () => { if (!res.headersSent) reject(res, 502, 'Upstream failed'); else res.destroy(); });
      req.pipe(upstream);
    } catch {
      reject(res, 400, 'Invalid or blocked destination');
    }
  });

  server.on('connect', async (req, client, head) => {
    if (!authorized(req.headers['proxy-authorization'])) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Bleak private proxy"\r\n\r\n');
      return;
    }
    try {
      const target = new URL(`http://${req.url}`);
      if (!target.hostname || !target.port || target.pathname !== '/') throw new Error('Invalid target');
      const port = validatePort(target.port);
      const address = await resolvePublic(target.hostname);
      const upstream = net.connect({ host: address, port, timeout: 30000 });
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        client.pipe(upstream).pipe(client);
      });
      upstream.on('timeout', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
      client.on('close', () => upstream.destroy());
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.maxConnections = 64;
  return server;
}
