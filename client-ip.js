import { BlockList, isIP } from 'node:net';
const normalize = (v) => String(v || '').replace(/^::ffff:/, '');
export function createClientIpResolver(env = process.env) {
  const hops = Number(env.TRUST_PROXY_HOPS || 0),
    ranges = String(env.TRUSTED_PROXY_CIDRS || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    list = new BlockList();
  if (!Number.isInteger(hops) || hops < 0 || hops > 5)
    throw Error('TRUST_PROXY_HOPS must be an integer from 0 to 5.');
  if (hops && !ranges.length)
    throw Error('Trusted proxy hops require an explicit TRUSTED_PROXY_CIDRS allowlist.');
  for (const range of ranges) {
    const [address, prefix] = range.split('/'),
      family = isIP(address);
    if (!family) throw Error('Invalid trusted proxy IP range.');
    if (prefix === undefined) list.addAddress(address, family === 6 ? 'ipv6' : 'ipv4');
    else {
      const bits = Number(prefix);
      if (!Number.isInteger(bits) || bits <= 0 || bits > (family === 6 ? 128 : 32))
        throw Error('Invalid trusted proxy subnet prefix.');
      list.addSubnet(address, bits, family === 6 ? 'ipv6' : 'ipv4');
    }
  }
  return (req) => {
    const peer = normalize(req.socket?.remoteAddress) || 'unknown',
      version = isIP(peer);
    if (!hops || !version || !list.check(peer, version === 6 ? 'ipv6' : 'ipv4')) return peer;
    const forwarded = String(req.headers?.['x-forwarded-for'] || '')
      .split(',')
      .map((x) => normalize(x.trim()));
    if (forwarded.length < hops || forwarded.some((ip) => !isIP(ip))) return peer;
    return forwarded[forwarded.length - hops];
  };
}
