import dns from 'node:dns/promises';
import net from 'node:net';
import {
  BLOCKED_HOSTNAMES,
  isPrivateOrReservedIp,
  normalizeInputUrl,
} from './ipValidation.ts';

export { isPrivateOrReservedIp, normalizeInputUrl };

export async function assertPublicTargetHost(urlString: string): Promise<void> {
  const parsed = new URL(urlString);
  const host = parsed.hostname.toLowerCase();

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Blocked non-public hostname: ${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`Blocked private or reserved IP address: ${host}`);
    }
    return;
  }

  let addresses: Array<{ address: string; family: number }> = [];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Unable to resolve DNS for ${host}. Verify the domain exists.`);
  }

  if (!addresses.length) {
    throw new Error(`No public DNS records found for ${host}.`);
  }

  for (const addr of addresses) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error(`Domain ${host} resolves to a private or reserved network address and cannot be audited.`);
    }
  }
}
