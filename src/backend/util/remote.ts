/**
 * One copy of the remote-address normalisation that three security surfaces
 * share: the PIN lockout in the hub, the HTTP rate limiter and the WS session
 * bookkeeping all key per *device*, so a phone must not get a fresh allowance
 * by reconnecting from a different-looking spelling of the same address.
 * IPv4-mapped IPv6 (`::ffff:10.0.0.1`) and IPv6 zone suffixes (`%eth0`) fold
 * into the bare address; an absent address is one shared `unknown` bucket.
 */
export function normaliseRemoteAddress(address: string | null): string {
  if (!address) return 'unknown';
  const bare = address.startsWith('::ffff:') ? address.slice(7) : address;
  const zone = bare.indexOf('%');

  return zone === -1 ? bare : bare.slice(0, zone);
}
