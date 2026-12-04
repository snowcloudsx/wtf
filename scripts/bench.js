import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';

const url = new URL(process.argv[2] || 'http://127.0.0.1:8080/');
const requests = Number(process.argv[3] || 500);
const concurrency = Number(process.argv[4] || 20);
if (!['http:', 'https:'].includes(url.protocol) || !Number.isInteger(requests) || requests < 1 || requests > 100000 ||
    !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 1000) {
  throw new Error('Usage: npm run bench -- [http(s) URL] [1-100000 requests] [1-1000 concurrency]');
}

const client = url.protocol === 'https:' ? https : http;
const agent = new client.Agent({ keepAlive: true, maxSockets: concurrency });
const durations = [];
let next = 0;

async function runOne() {
  const start = performance.now();
  await new Promise((resolve, reject) => {
    client.get(url, { agent }, response => {
      response.resume();
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 400) reject(new Error(`HTTP ${response.statusCode}`));
        else resolve();
      });
      response.on('error', reject);
    }).on('error', reject);
  });
  durations.push(performance.now() - start);
}

const start = performance.now();
await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, async () => {
  while (next < requests) {
    next++;
    await runOne();
  }
}));
const elapsed = (performance.now() - start) / 1000;
durations.sort((a, b) => a - b);
const percentile = p => durations[Math.min(durations.length - 1, Math.ceil(durations.length * p) - 1)].toFixed(1);
console.log(`${requests} requests in ${elapsed.toFixed(2)}s; ${(requests / elapsed).toFixed(0)} req/s`);
console.log(`latency p50 ${percentile(0.5)}ms, p95 ${percentile(0.95)}ms, p99 ${percentile(0.99)}ms`);
agent.destroy();
