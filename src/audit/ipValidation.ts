export const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

export function detectIpVersion(ip: string): 0 | 4 | 6 {
  const cleanIp = ip.replace(/^\[|\]$/g, '').split('%')[0];
  const parts = cleanIp.split('.');
  if (
    parts.length === 4 &&
    parts.every(p => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255)
  ) {
    return 4;
  }
  if (cleanIp.includes(':') && /^[0-9a-fA-F:.]+$/.test(cleanIp)) {
    return 6;
  }
  return 0;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleanIp = ip.replace(/^\[|\]$/g, '').split('%')[0];
  const version = detectIpVersion(cleanIp);

  if (version === 4) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (version === 6) {
    const lower = cleanIp.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
    if (/^(fe80|fc|fd)/i.test(lower)) return true; // link-local or unique local
    if (lower.startsWith('ff')) return true; // multicast
    return false;
  }

  return false;
}

export function normalizeInputUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a website URL to audit.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid URL format. Enter a valid http:// or https:// website address.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only HTTP and HTTPS protocols are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private, loopback, and internal hostnames cannot be audited.');
  }

  const ipVer = detectIpVersion(host);
  if (ipVer !== 0 && isPrivateOrReservedIp(host)) {
    throw new Error('Private or reserved IP addresses cannot be audited.');
  }

  if (ipVer === 0 && !host.includes('.')) {
    throw new Error('Please enter a fully qualified public domain name (for example, https://example.com).');
  }

  parsed.hash = '';
  return parsed.toString();
}
