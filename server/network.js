import os from 'node:os';

const PREFERRED_INTERFACES = ['en0', 'en1', 'wlan0', 'wlp', 'Wi-Fi', 'Ethernet'];

/**
 * Returns the host machine's primary non-internal IPv4 LAN address,
 * preferring Wi-Fi/Ethernet interfaces and falling back to 'localhost'.
 */
export function getLanIp() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({ name, address: addr.address });
      }
    }
  }

  if (candidates.length === 0) {
    return 'localhost';
  }

  for (const pref of PREFERRED_INTERFACES) {
    const match = candidates.find(
      (c) => c.name.toLowerCase() === pref.toLowerCase() || c.name.toLowerCase().startsWith(pref.toLowerCase())
    );
    if (match) return match.address;
  }

  const privateRange = candidates.find(
    (c) =>
      c.address.startsWith('192.168.') ||
      c.address.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(c.address)
  );
  return (privateRange || candidates[0]).address;
}
