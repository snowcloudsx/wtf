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

export async function resolvePublic(hostname) {
  if (!hostname || hostname.length > 253 || hostname.endsWith('.local')) {
    throw new Error('Host is not allowed');
  }
  if (ipaddr.isValid(hostname)) {
    if (!isPublicAddress(hostname)) throw new Error('Address is not public');
    return hostname;
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: false });
  const publicAddress = addresses.find(({ address }) => isPublicAddress(address));
  if (!publicAddress) throw new Error('Host has no public address');
  return publicAddress.address;
}

export function validatePort(port) {
  if (!allowedPorts.has(Number(port))) throw new Error('Port is not allowed');
  return Number(port);
}
