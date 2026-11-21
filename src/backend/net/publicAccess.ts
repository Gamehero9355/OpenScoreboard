/**
 * Public origin configuration (Cloudflare Tunnel).
 *
 * The scoreboard still owns everything; a tunnel only forwards requests to the
 * same local HTTP server. Two consequences shape this module:
 *
 *  1. cloudflared connects back to this machine, so the TCP socket of a public
 *     request is *loopback*. `remoteAddress` alone must never be used to decide
 *     "this is the host PC" once a public origin is configured, or every remote
 *     visitor would inherit loopback's automatic admin.
 *  2. the only trustworthy statement about the public side is the origin the
 *     operator configured here. Headers sent by a request are compared with
 *     that value; they are never used to *grant* a role. The Cloudflare marker
 *     headers are used solely to withhold loopback privileges.
 */
import type { IncomingHttpHeaders } from 'node:http';

export interface PublicOrigin {
  /** Canonical origin, e.g. `https://scoreboard.example.com` (no trailing slash). */
  origin: string;
  /** Lowercased hostname of the origin, e.g. `scoreboard.example.com`. */
  host: string;
}

export interface PublicAccessConfig {
  origin: PublicOrigin | null;
  /**
   * `PUBLIC_HOST_ACCESS`. Unset is `true`: installs that never configured the
   * variable keep the behaviour they always had (admin token works from any
   * address that can reach the server).
   */
  hostAccessAllowed: boolean;
}

/** The split of a `Host` header; `port` is '' when the header carries none. */
export interface HostParts {
  host: string;
  port: string;
}

/** Split a `Host` header into host and port, both lowercased. IPv6 is bracketed. */
export function hostParts(value: string): HostParts {
  const raw = value.trim().toLowerCase();

  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');

    if (end >= 0) {
      return { host: raw.slice(0, end + 1), port: raw.slice(end + 2) };
    }

    return { host: raw, port: '' };
  }

  const colon = raw.lastIndexOf(':');

  return colon < 0 ? { host: raw, port: '' } : { host: raw.slice(0, colon), port: raw.slice(colon + 1) };
}

/** Express and raw Node headers can arrive as a one-element array. */
export function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;

  return value ?? null;
}

/**
 * Validate `PUBLIC_ORIGIN` and reduce it to the two values the security checks
 * need. An origin is a scheme + host (+ optional port) and nothing else: a path,
 * query, fragment or credential would make the "exact match" rule ambiguous.
 *
 * Non-HTTPS is refused in every environment. A Cloudflare Tunnel public
 * hostname is always HTTPS; accepting `http://` would allow a downgraded origin
 * to be mistaken for the real one. That is the strict, safe reading of
 * "only accept HTTPS origins in production".
 */
export function parsePublicOrigin(raw: string | undefined): PublicOrigin | null {
  const value = (raw ?? '').trim();

  if (!value) return null;

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('PUBLIC_ORIGIN must be an absolute URL, e.g. https://scoreboard.example.com');
  }

  if (url.protocol !== 'https:') {
    throw new Error(`PUBLIC_ORIGIN must use https:// (got ${url.protocol})`);
  }

  if (url.username || url.password) {
    throw new Error('PUBLIC_ORIGIN must not contain credentials');
  }

  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('PUBLIC_ORIGIN must be an origin only: no path, query or fragment');
  }

  if (url.port !== '' && url.port !== '443') {
    throw new Error('PUBLIC_ORIGIN must not specify a non-default port');
  }

  const host = url.hostname.toLowerCase();

  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    throw new Error('PUBLIC_ORIGIN must name a public hostname, not localhost or an IP address');
  }

  return { origin: url.origin, host };
}

/** `false`/`0`/`no`/`off` disable public Host access; unset keeps the old behaviour. */
export function parsePublicHostAccess(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();

  if (value === '') return true;

  if (value === 'true' || value === '1' || value === 'yes' || value === 'on') return true;

  if (value === 'false' || value === '0' || value === 'no' || value === 'off') return false;

  throw new Error('PUBLIC_HOST_ACCESS must be true or false');
}

/** Read and validate both variables. Called once, before the server starts. */
export function loadPublicAccess(env: NodeJS.ProcessEnv = process.env): PublicAccessConfig {
  return {
    origin: parsePublicOrigin(env.PUBLIC_ORIGIN),
    hostAccessAllowed: parsePublicHostAccess(env.PUBLIC_HOST_ACCESS),
  };
}

/** True when a `Host` header names the configured public hostname. */
export function isPublicHostHeader(value: string | null | undefined, origin: PublicOrigin | null): boolean {
  if (!origin || !value) return false;
  const { host, port } = hostParts(value);

  return host === origin.host && (port === '' || port === '443');
}

/** True when an `Origin` header is exactly the configured public origin. */
export function isPublicOriginHeader(value: string | null | undefined, origin: PublicOrigin | null): boolean {
  return !!origin && !!value && value === origin.origin;
}

/**
 * Did this request come through the public origin?
 *
 * A matching Host or Origin is enough. When the tunnel is configured we also
 * treat Cloudflare's own markers as public: cloudflared adds them to every
 * tunneled request, so a remote client cannot suppress them by forging a local
 * `Host` and connecting with no `Origin`. This check only ever *withholds*
 * privileges, so a local script that adds the header can only hurt itself.
 */
export function isPublicRequest(headers: IncomingHttpHeaders, origin: PublicOrigin | null): boolean {
  if (!origin) return false;

  if (isPublicHostHeader(headerValue(headers.host), origin)) return true;

  if (isPublicOriginHeader(headerValue(headers.origin), origin)) return true;

  return headers['cf-ray'] !== undefined || headers['cf-connecting-ip'] !== undefined;
}

/**
 * Host-only surface: the management pages, the admin-only API endpoints, and
 * nothing a spectator or a field operator needs. Every path is normalised so a
 * trailing slash or a letter case difference cannot slip past the gate.
 */
const HOST_PAGE_PREFIXES = ['/host', '/setup', '/teams', '/settings'];

const HOST_API_PATHS = new Set([
  '/api/public-sync/status',
  '/api/public-sync/config',
  '/api/public-sync/snapshot',
  '/api/public-sync/stop',
  '/api/system',
  '/api/logs',
  '/api/links',
  '/api/history',
  '/api/export/events.csv',
  '/api/export/tournament.json',
  '/api/backup',
  '/api/restore',
  '/api/prune',
  '/api/access/rotate',
]);

export function isHostOnlyPath(path: string): boolean {
  const clean = path.split('?')[0]?.replace(/\/+$/, '').toLowerCase() ?? '';

  if (HOST_PAGE_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`))) return true;

  return HOST_API_PATHS.has(clean);
}
