import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Full IPv4 / IPv6 network guard blocking private, loopback, link-local,
 * CGNAT, ULA, multicast, cloud metadata, and IPv4-mapped / translated IPv6
 * addresses (decimal or hex), with DNS resolution and per-hop redirect validation.
 */

function parseIpv4ToBigInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    acc = (acc << 8n) | BigInt(n);
  }
  return acc;
}

function parseIpv6ToBigInt(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) to two 16-bit hex groups
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4ToBigInt(ip.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = Number((v4 >> 16n) & 0xffffn).toString(16);
    const lo = Number(v4 & 0xffffn).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1]
    ? doubleColonParts[1].split(':')
    : [];

  let groups;
  if (doubleColonParts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  let acc = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    acc = (acc << 16n) | BigInt(parseInt(g, 16));
  }
  return acc;
}

function ipv4InCidr(v4BigInt, baseIp, prefixLen) {
  const base = parseIpv4ToBigInt(baseIp);
  if (base === null) return false;
  const shift = BigInt(32 - prefixLen);
  return (v4BigInt >> shift) === (base >> shift);
}

function ipv6InCidr(v6BigInt, baseIp, prefixLen) {
  const base = parseIpv6ToBigInt(baseIp);
  if (base === null) return false;
  const shift = BigInt(128 - prefixLen);
  return (v6BigInt >> shift) === (base >> shift);
}

function isPrivateOrReservedIpv4BigInt(v4) {
  return (
    ipv4InCidr(v4, '0.0.0.0', 8) ||        // "This" network
    ipv4InCidr(v4, '10.0.0.0', 8) ||       // RFC 1918
    ipv4InCidr(v4, '100.64.0.0', 10) ||    // CGNAT (RFC 6598)
    ipv4InCidr(v4, '127.0.0.0', 8) ||      // Loopback
    ipv4InCidr(v4, '169.254.0.0', 16) ||   // Link-local / Cloud Metadata (169.254.169.254)
    ipv4InCidr(v4, '172.16.0.0', 12) ||    // RFC 1918
    ipv4InCidr(v4, '192.0.0.0', 24) ||     // IETF Protocol Assignments
    ipv4InCidr(v4, '192.0.2.0', 24) ||     // TEST-NET-1
    ipv4InCidr(v4, '192.168.0.0', 16) ||   // RFC 1918
    ipv4InCidr(v4, '198.18.0.0', 15) ||    // Benchmarking
    ipv4InCidr(v4, '198.51.100.0', 24) ||  // TEST-NET-2
    ipv4InCidr(v4, '203.0.113.0', 24) ||   // TEST-NET-3
    ipv4InCidr(v4, '224.0.0.0', 4) ||      // Multicast
    ipv4InCidr(v4, '240.0.0.0', 4)         // Reserved / Broadcast
  );
}

export function isPrivateOrReservedIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Block obfuscated single-integer, hex, or octal IPv4 forms
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(ip)) return true;

  const ipType = net.isIP(ip);
  if (ipType === 4) {
    const v4 = parseIpv4ToBigInt(ip);
    return v4 === null ? true : isPrivateOrReservedIpv4BigInt(v4);
  }
  if (ipType === 6) {
    const v6 = parseIpv6ToBigInt(ip);
    if (v6 === null) return true;

    // Unspecified (::) and Loopback (::1)
    if (v6 === 0n || v6 === 1n) return true;
    // IPv4-mapped IPv6 (::ffff:0:0/96) — handles both ::ffff:127.0.0.1 and ::ffff:7f00:1
    if (ipv6InCidr(v6, '::ffff:0:0', 96)) {
      return isPrivateOrReservedIpv4BigInt(v6 & 0xffffffffn);
    }
    // IPv4-translated (::ffff:0:0:0/96) and NAT64 well-known prefix (64:ff9b::/96)
    if (ipv6InCidr(v6, '::ffff:0:0:0', 96) || ipv6InCidr(v6, '64:ff9b::', 96)) {
      return isPrivateOrReservedIpv4BigInt(v6 & 0xffffffffn);
    }
    // IPv4-compatible IPv6 (::/96)
    if (ipv6InCidr(v6, '::', 96)) {
      return isPrivateOrReservedIpv4BigInt(v6 & 0xffffffffn);
    }
    // 6to4 (2002::/16) — embedded IPv4 in bits 16..47
    if (ipv6InCidr(v6, '2002::', 16)) {
      const embeddedV4 = (v6 >> 80n) & 0xffffffffn;
      if (isPrivateOrReservedIpv4BigInt(embeddedV4)) return true;
    }
    // Teredo (2001::/32)
    if (ipv6InCidr(v6, '2001::', 32)) return true;
    // Unique local (fc00::/7), Link-local (fe80::/10), Site-local (fec0::/10), Multicast (ff00::/8)
    if (
      ipv6InCidr(v6, 'fc00::', 7) ||
      ipv6InCidr(v6, 'fe80::', 10) ||
      ipv6InCidr(v6, 'fec0::', 10) ||
      ipv6InCidr(v6, 'ff00::', 8) ||
      ipv6InCidr(v6, '2001:db8::', 32)
    ) {
      return true;
    }
    return false;
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

export function hostnameMatchesAllowedDomains(hostname, allowedDomains) {
  if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) return true;
  const host = String(hostname || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  return allowedDomains.some((d) => {
    const clean = String(d || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    return Boolean(clean) && (host === clean || host.endsWith(`.${clean}`));
  });
}

export async function validateExternalUrl(rawUrl, options = {}) {
  const { allowedDomains = null, allowHttp = false } = options;
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return { valid: false, reason: 'Only HTTPS URLs are permitted' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded URL credentials are not permitted' };
  }
  if (parsed.port && parsed.port !== '443' && !(allowHttp && parsed.port === '80')) {
    return { valid: false, reason: 'Non-standard network ports are not permitted' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return { valid: false, reason: 'Missing hostname' };

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.home.arpa')
  ) {
    return { valid: false, reason: 'Private or internal hostname is blocked' };
  }

  if (net.isIP(host) || /^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { valid: false, reason: 'Private or reserved IP address is blocked' };
    }
    if (allowedDomains && allowedDomains.length > 0) {
      return { valid: false, reason: 'Direct IP addresses are not permitted for allowlisted domains' };
    }
    return { valid: true, url: parsed, resolvedIps: [host] };
  }

  if (allowedDomains && !hostnameMatchesAllowedDomains(host, allowedDomains)) {
    return { valid: false, reason: `Domain ${host} is not in the allowed retailer list` };
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { valid: false, reason: 'Hostname could not be resolved' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { valid: false, reason: 'Hostname resolved to a private or reserved IP address' };
      }
    }
    return { valid: true, url: parsed, resolvedIps: records.map((r) => r.address) };
  } catch {
    return { valid: false, reason: 'DNS resolution failed for external host' };
  }
}

export async function safeExternalFetch(rawUrl, options = {}) {
  const {
    allowedDomains = null,
    maxRedirects = 3,
    timeoutMs = 7000,
    headers = {},
    method = 'GET',
    body = undefined,
  } = options;

  let currentUrl = String(rawUrl || '').trim();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await validateExternalUrl(currentUrl, { allowedDomains });
    if (!check.valid) {
      throw new Error(check.reason || 'Blocked external URL');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetch(check.url.toString(), {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: check.url.toString() };
      }
      if (hop === maxRedirects) {
        throw new Error('Too many HTTP redirects');
      }
      try {
        currentUrl = new URL(location, check.url).toString();
      } catch {
        throw new Error('Invalid redirect target URL');
      }
      continue;
    }

    return { response, finalUrl: check.url.toString() };
  }

  throw new Error('Too many HTTP redirects');
}
