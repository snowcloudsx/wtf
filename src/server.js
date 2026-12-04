import http from 'node:http';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { server as wisp, logging } from '@mercuryworkshop/wisp-js/server';
import { scramjetPath } from '@mercuryworkshop/scramjet/path';
import { controllerPath } from '@mercuryworkshop/scramjet-controller/path';
import { createForwardProxy } from './forward-proxy.js';
import { resolvePublic } from './network.js';
import { createTrafficLimiter } from './traffic-limit.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const appPort = Number(process.env.PORT || 8080);
const forwardPort = Number(process.env.FORWARD_PORT || 3128);
const host = process.env.HOST || '127.0.0.1';
const credential = process.env.PROXY_CREDENTIAL;
const traffic = createTrafficLimiter({
  bytesPerIpHour: Number(process.env.MAX_IP_EGRESS_MB_PER_HOUR || 2048) * 1024 * 1024
});

logging.set_level(logging.ERROR);
Object.assign(wisp.options, {
  allow_udp_streams: false,
  allow_direct_ip: true,
  allow_private_ips: false,
  allow_loopback_ips: false,
  hostname_blacklist: [/^::ffff:/i, /^0:0:0:0:0:ffff:/i],
  port_whitelist: [80, 443, 8080, 8443],
  stream_limit_total: 32,
  dns_method: resolvePublic,
  // Wisp JS 0.4.1 compares this value with Date.now() differences in milliseconds.
  dns_ttl: 10_000,
  parse_real_ip: false
});

const packageDist = name => path.dirname(fileURLToPath(import.meta.resolve(name)));
const runtimeSources = [
  ['/bootstrap-client.js', path.join(packageDist('@mercuryworkshop/proxy-bootstrap'), 'bootstrap-client.js'), 'text/javascript; charset=utf-8'],
  ['/controller/controller.api.js', path.join(controllerPath, 'controller.api.js'), 'text/javascript; charset=utf-8'],
  ['/controller/controller.inject.js', path.join(controllerPath, 'controller.inject.js'), 'text/javascript; charset=utf-8'],
  ['/controller/controller.sw.js', path.join(controllerPath, 'controller.sw.js'), 'text/javascript; charset=utf-8'],
  ['/scram/scramjet.js', path.join(scramjetPath, 'scramjet.js'), 'text/javascript; charset=utf-8'],
  ['/scram/scramjet.wasm', path.join(scramjetPath, 'scramjet.wasm'), 'application/wasm'],
  ['/scram/scramjet-utils.js', path.join(packageDist('@mercuryworkshop/scramjet-utils'), 'scramjet-utils.js'), 'text/javascript; charset=utf-8'],
  ['/clients/libcurl-client.js', path.join(packageDist('@mercuryworkshop/libcurl-transport'), 'index.js'), 'text/javascript; charset=utf-8']
];
const runtimeFiles = await Promise.all(runtimeSources.map(async ([suffix, filename, type]) =>
  [suffix, await fs.readFile(filename), type]));
const runtimeHash = crypto.createHash('sha256');
for (const [, body] of runtimeFiles) runtimeHash.update(body);
const runtimePrefix = `/runtime/${runtimeHash.digest('hex').slice(0, 12)}`;
const config = {
  transport: 'libcurl', swPath: '/sw.js', wispPath: '/wisp/',
  scramjetBundlePath: `${runtimePrefix}/scram/scramjet.js`,
  scramjetWasmPath: `${runtimePrefix}/scram/scramjet.wasm`,
  scramjetUtilsBundlePath: `${runtimePrefix}/scram/scramjet-utils.js`,
  libcurlClientPath: `${runtimePrefix}/clients/libcurl-client.js`,
  scramjetControllerApiPath: `${runtimePrefix}/controller/controller.api.js`,
  scramjetControllerInjectPath: `${runtimePrefix}/controller/controller.inject.js`,
  scramjetControllerSwPath: `${runtimePrefix}/controller/controller.sw.js`
};
const appScript = await fs.readFile(path.join(root, 'app.js'));
const appVersion = crypto.createHash('sha256').update(appScript).digest('hex').slice(0, 12);
const assets = new Map([
  ['/', { body: Buffer.from((await fs.readFile(path.join(root, 'index.html'), 'utf8')).replace('__APP_VERSION__', appVersion)), type: 'text/html; charset=utf-8' }],
  ['/app.js', { body: appScript, type: 'text/javascript; charset=utf-8' }],
  ['/credits', { body: await fs.readFile(path.join(root, 'credits.html')), type: 'text/html; charset=utf-8' }],
  ['/sw.js', { body: Buffer.from(`importScripts("${config.scramjetControllerSwPath}");\naddEventListener("fetch", e => { if ($scramjetController.shouldRoute(e)) e.respondWith($scramjetController.route(e)); });\n`), type: 'text/javascript; charset=utf-8' }],
  ['/bootstrap-init.js', { body: Buffer.from(`async function initBootstrap() { const { init } = await import("${runtimePrefix}/bootstrap-client.js"); return init(${JSON.stringify(config)}); }\n`), type: 'text/javascript; charset=utf-8' }],
  ...runtimeFiles.map(([suffix, body, type]) => [`${runtimePrefix}${suffix}`, { body, type }])
]);

const app = http.createServer(async (req, res) => {
  const requestedUrl = new URL(req.url, 'http://localhost');
  const pathname = requestedUrl.pathname;
  if (pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  const entry = assets.get(pathname);
  if (!entry || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const body = entry.body;
    res.writeHead(200, {
      'content-type': entry.type,
      'content-length': body.length,
      'cache-control': pathname.startsWith(`${runtimePrefix}/`) ||
        (pathname === '/app.js' && requestedUrl.searchParams.get('v') === appVersion)
        ? 'public, max-age=31536000, immutable' : 'no-store',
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
    if (!traffic.accept(socket, ip)) {
      socket.destroy();
      return;
    }
    wisp.routeRequest(req, socket, head);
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
  traffic.stop();
  app.close();
  forward?.close();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
