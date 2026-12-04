import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { isPublicAddress } from '../src/network.js';
import { createForwardProxy, verifyProxyAuth } from '../src/forward-proxy.js';

const user = 'tester';
const password = 'long-test-password';
const salt = 'test-salt';
const credential = `${user}:${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;

test('destination filtering rejects local and private addresses', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('1.1.1.1'), true);
});

test('proxy credentials are checked', () => {
  assert.equal(verifyProxyAuth(`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, credential), true);
  assert.equal(verifyProxyAuth(`Basic ${Buffer.from(`${user}:wrong`).toString('base64')}`, credential), false);
  assert.equal(verifyProxyAuth(undefined, credential), false);
});

test('forward proxy requires authentication and blocks loopback targets', async () => {
  const server = createForwardProxy({ credential });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const request = headers => new Promise(resolve => {
    http.get({ host: '127.0.0.1', port, path: 'http://127.0.0.1/', headers }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
  });
  try {
    assert.equal(await request({}), 407);
    assert.equal(await request({ 'Proxy-Authorization': `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` }), 400);
    assert.equal(await request({ 'Proxy-Authorization': `Basic ${Buffer.from(`${user}:wrong`).toString('base64')}` }), 407);
    assert.equal(await request({ 'Proxy-Authorization': `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` }), 400);
    const connectResponse = await new Promise(resolve => {
      const socket = net.connect(port, '127.0.0.1');
      let response = '';
      socket.on('connect', () => socket.write(`CONNECT 127.0.0.1:443 HTTP/1.1\r\nProxy-Authorization: Basic ${Buffer.from(`${user}:${password}`).toString('base64')}\r\n\r\n`));
      socket.on('data', data => { response += data.toString(); });
      socket.on('end', () => resolve(response));
    });
    assert.match(connectResponse, /^HTTP\/1\.1 403 Forbidden/);
  } finally {
    server.close();
  }
});
