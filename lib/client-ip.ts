/**
 * The address a request came from. Every proxy adds the address it saw to the
 * end of X-Forwarded-For, and the sender can put anything in front of that. So
 * we count from the end: TRUSTED_PROXY_COUNT is how many proxies of our own
 * hosting the request passes (1 for one load balancer, 2 with a CDN before it).
 */
export function clientIp(headers: Headers): string | null {
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  const count = Math.max(1, Math.trunc(Number(process.env.TRUSTED_PROXY_COUNT)) || 1);
  return hops[Math.max(0, hops.length - count)] ?? null;
}

/**
 * What to count attempts by. One IPv6 customer owns a whole block of addresses
 * (a /64) and could use a new one for each attempt, so the block counts as one.
 */
export function ipGroup(ip: string | null): string {
  if (!ip) return "unknown";
  // IPv4, perhaps written as "::ffff:1.2.3.4" or with a port behind it.
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)(?::\d+)?$/i.exec(ip);
  if (v4) return v4[1];
  const [head, tail] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = Array(Math.max(0, 8 - start.length - end.length)).fill("0");
  return [...start, ...zeros, ...end].slice(0, 4).join(":");
}
