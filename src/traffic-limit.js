const HOUR = 60 * 60 * 1000;

export function createTrafficLimiter({ perIpConnections = 8, totalConnections = 300,
  newConnectionsPerMinute = 1200,
  bytesPerIpHour = 2 * 1024 * 1024 * 1024 } = {}) {
  if (![perIpConnections, totalConnections, newConnectionsPerMinute, bytesPerIpHour]
    .every(value => Number.isFinite(value) && value > 0)) {
    throw new Error('Traffic limits must be positive numbers');
  }
  const usageByIp = new Map();
  const live = new Set();
  let admissionStart = Date.now();
  let admissions = 0;

  function getUsage(ip) {
    const now = Date.now();
    let usage = usageByIp.get(ip);
    if (!usage) {
      usage = { connections: 0, bytes: 0, start: now };
      usageByIp.set(ip, usage);
    } else if (now - usage.start >= HOUR) {
      usage.bytes = 0;
      usage.start = now;
    }
    return usage;
  }

  function account(record) {
    const bytes = record.socket.bytesWritten;
    const delta = Math.max(0, bytes - record.lastBytes);
    record.lastBytes = bytes;
    const usage = getUsage(record.ip);
    usage.bytes += delta;
    if (usage.bytes > bytesPerIpHour && !record.socket.destroyed) record.socket.destroy();
  }

  function sample() {
    for (const record of live) account(record);
    for (const [ip, usage] of usageByIp) {
      if (usage.connections === 0 && Date.now() - usage.start >= HOUR) usageByIp.delete(ip);
    }
  }

  const timer = setInterval(sample, 5000);
  timer.unref();
  return {
    accept(socket, ip) {
      const now = Date.now();
      if (now - admissionStart >= 60_000) {
        admissionStart = now;
        admissions = 0;
      }
      if (live.size >= totalConnections || admissions >= newConnectionsPerMinute) return false;
      const usage = getUsage(ip);
      if (usage.connections >= perIpConnections || usage.bytes >= bytesPerIpHour) return false;
      admissions++;
      usage.connections++;
      const record = { socket, ip, lastBytes: socket.bytesWritten };
      live.add(record);
      socket.once('close', () => {
        account(record);
        live.delete(record);
        getUsage(ip).connections--;
      });
      return true;
    },
    sample,
    stop() { clearInterval(timer); }
  };
}
