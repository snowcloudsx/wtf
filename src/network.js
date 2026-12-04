import dns from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

export const allowedPorts = new Set([80, 443, 8080, 8443]);

export function isPublicAddress(address) {
  try {
    const parsed = ipaddr.process(address);
    return parsed.range() === 'unicast';
  } catch {
    return false;
  }
}

export function createPublicResolver({ lookup = dns.lookup, ttlMs = 10_000,
  maxEntries = 1024, now = Date.now } = {}) {
  const cache = new Map();
  return async function resolvePublic(hostname) {
    if (typeof hostname !== 'string' || !hostname || hostname.length > 253 || /\.local\.?$/i.test(hostname)) {
      throw new Error('Host is not allowed');
    }
    if (ipaddr.isValid(hostname)) {
      if (!isPublicAddress(hostname)) throw new Error('Address is not public');
      return hostname;
    }
    const key = hostname.toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return cached.result;
    cache.delete(key);
    const result = Promise.resolve()
      .then(() => lookup(hostname, { all: true, verbatim: false }))
      .then(addresses => {
        const publicAddress = addresses.find(({ address }) => isPublicAddress(address));
        if (!publicAddress) throw new Error('Host has no public address');
        return publicAddress.address;
      });
    cache.set(key, { result, expires: now() + ttlMs });
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
    result.catch(() => {
      if (cache.get(key)?.result === result) cache.delete(key);
    });
    return result;
  };
}

export const resolvePublic = createPublicResolver();

export function validatePort(port) {
  if (!allowedPorts.has(Number(port))) throw new Error('Port is not allowed');
  return Number(port);
}
