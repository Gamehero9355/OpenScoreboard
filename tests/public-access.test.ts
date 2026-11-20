/**
 * Secure public access through Cloudflare Tunnel.
 *
 * The tunnel terminates TLS at Cloudflare and connects back to the host PC, so
 * a public browser's socket is a *loopback* socket as far as Node is concerned.
 * These tests pin the two properties that make that safe:
 *
 *  1. only the explicitly configured HTTPS origin is accepted, in both the
 *     HTTP cross-site check and the WebSocket upgrade check;
 *  2. a public request never inherits loopback's automatic admin -- with host
 *     access disabled, even a valid admin token stays read-only, while field
 *     operators keep scoring.
 */
import http from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startServer, type RunningServer } from '../src/backend/index';
import {
  headerValue,
  hostParts,
  isHostOnlyPath,
  isPublicHostHeader,
  isPublicRequest,
  loadPublicAccess,
  parsePublicHostAccess,
  parsePublicOrigin,
} from '../src/backend/net/publicAccess';
import { PROTOCOL_VERSION, type ClientHelloMessage, type ServerMessage } from '../src/shared/types';

/** Parse one documented response body; the assertions below check its shape. */
function parseBody<T>(body: string): T {
  // SAFETY: tests parse only responses whose documented shape they assert on; a wrong shape fails those assertions
  return JSON.parse(body) as T;
}

const PUBLIC_ORIGIN = 'https://scoreboard.example.com';

const PUBLIC_HOST = 'scoreboard.example.com';

interface Started {
  server: RunningServer;
  dataDir: string;
  clientDir: string;
  adminToken: string;
}

const started: Started[] = [];

/**
 * Start a server with the given variables set, then restore the environment
 * immediately: `startServer` captures both values at start-up, so a later file
 * in the same worker never sees a leaked variable.
 */
async function startWith(origin: string | undefined, hostAccess: string | undefined): Promise<Started> {
  const savedOrigin = process.env.PUBLIC_ORIGIN;
  const savedHostAccess = process.env.PUBLIC_HOST_ACCESS;

  if (origin === undefined) delete process.env.PUBLIC_ORIGIN;
  else process.env.PUBLIC_ORIGIN = origin;

  if (hostAccess === undefined) delete process.env.PUBLIC_HOST_ACCESS;
  else process.env.PUBLIC_HOST_ACCESS = hostAccess;

  const dataDir = mkdtempSync(join(tmpdir(), 'tsb-public-'));
  const clientDir = mkdtempSync(join(tmpdir(), 'tsb-public-client-'));
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><title>Tournament Scoreboard</title>');

  try {
    const server = await startServer({
      port: 0,
      dataDir,
      clientDir,
      quiet: true,
      autoPort: false,
      mdnsName: 'scoreboard-public-test',
    });

    const match = /#t=([^&]+)/.exec(server.ready.adminUrl);
    const entry: Started = { server, dataDir, clientDir, adminToken: match?.[1] ?? '' };
    started.push(entry);

    return entry;
  } finally {
    if (savedOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
    else process.env.PUBLIC_ORIGIN = savedOrigin;

    if (savedHostAccess === undefined) delete process.env.PUBLIC_HOST_ACCESS;
    else process.env.PUBLIC_HOST_ACCESS = savedHostAccess;
  }
}

afterAll(async () => {
  for (const { server, dataDir, clientDir } of started) {
    await server.close();

    for (const dir of [dataDir, clientDir]) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* Windows can keep a file locked for a moment */
      }
    }
  }

  started.length = 0;
});

/** Raw HTTP request, so the `Host` header is the one we actually send. */
function rawRequest(
  port: number,
  options: { path: string; method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port, path: options.path, method: options.method ?? 'GET', headers: options.headers },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
      },
    );

    request.on('error', reject);

    if (options.body === undefined) request.end();
    else {
      request.setHeader('content-length', Buffer.byteLength(options.body));
      request.end(options.body);
    }
  });
}

class SocketClient {
  readonly socket: WebSocket;
  readonly frames: ServerMessage[] = [];

  constructor(port: number, headers: Record<string, string> = {}) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    this.socket.on('message', (raw) => {
      this.frames.push(parseBody<ServerMessage>(String(raw)));
    });
  }

  open(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) return Promise.resolve();

    return new Promise((resolve, reject) => {
      this.socket.once('open', () => resolve());
      this.socket.once('error', reject);
    });
  }

  hello(options: { token?: string | null; pin?: string; readOnly?: boolean } = {}): void {
    const frame: ClientHelloMessage = { t: 'hello', protocol: PROTOCOL_VERSION, token: options.token ?? null };

    if (options.pin) frame.pin = options.pin;

    if (options.readOnly) frame.readOnly = true;
    this.socket.send(JSON.stringify(frame));
  }

  waitFor(predicate: (message: ServerMessage) => boolean, timeoutMs = 4000): Promise<ServerMessage> {
    const existing = this.frames.find(predicate);

    if (existing) return Promise.resolve(existing);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for a frame')), timeoutMs);

      const onMessage = (raw: WebSocket.RawData): void => {
        const parsed = parseBody<ServerMessage>(String(raw));

        if (!predicate(parsed)) return;
        clearTimeout(timer);
        this.socket.off('message', onMessage);
        resolve(parsed);
      };

      this.socket.on('message', onMessage);
    });
  }

  async role(): Promise<string> {
    const frame = await this.waitFor((message) => message.t === 'hello');

    return frame.t === 'hello' ? frame.role : '';
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.socket.readyState === WebSocket.CLOSED) {
        resolve();

        return;
      }

      this.socket.once('close', () => resolve());
      this.socket.close();
    });
  }
}

async function connectSocket(
  port: number,
  headers: Record<string, string>,
  hello: { token?: string | null; pin?: string; readOnly?: boolean } = {},
): Promise<SocketClient> {
  const client = new SocketClient(port, headers);

  await client.open();
  client.hello(hello);

  return client;
}

/** Whether a socket opened at all, for the rejection cases. */
async function canOpen(port: number, headers: Record<string, string>): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });

    socket.on('open', () => {
      socket.close();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });
}

/* ------------------------------------------------------------------ */
/* Configuration validation                                            */
/* ------------------------------------------------------------------ */

describe('PUBLIC_ORIGIN validation', () => {
  it('is unset by default, with host access left as it always was', () => {
    const config = loadPublicAccess({ PUBLIC_ORIGIN: undefined, PUBLIC_HOST_ACCESS: undefined });
    expect(config.origin).toBeNull();
    expect(config.hostAccessAllowed).toBe(true);
  });

  it('accepts a canonical https origin, with or without a trailing slash', () => {
    expect(parsePublicOrigin(PUBLIC_ORIGIN)).toEqual({ origin: PUBLIC_ORIGIN, host: PUBLIC_HOST });
    expect(parsePublicOrigin(`${PUBLIC_ORIGIN}/`)).toEqual({ origin: PUBLIC_ORIGIN, host: PUBLIC_HOST });
    expect(parsePublicOrigin('https://SCOREBOARD.EXAMPLE.COM')).toEqual({
      origin: PUBLIC_ORIGIN,
      host: PUBLIC_HOST,
    });
  });

  it('refuses non-HTTPS, credentials, paths, queries, fragments and odd ports', () => {
    for (const value of [
      'http://scoreboard.example.com',
      'ftp://scoreboard.example.com',
      'https://user:pass@scoreboard.example.com',
      'https://scoreboard.example.com/path',
      'https://scoreboard.example.com/?x=1',
      'https://scoreboard.example.com/#t=abc',
      'https://scoreboard.example.com:8443',
      'localhost',
    ]) {
      expect(() => parsePublicOrigin(value), value).toThrow();
    }
  });

  it('refuses a public origin that is the host PC itself', () => {
    for (const value of ['https://localhost', 'https://127.0.0.1', 'not a url']) {
      expect(() => parsePublicOrigin(value), value).toThrow();
    }
  });

  it('parses PUBLIC_HOST_ACCESS explicitly and keeps the old default when unset', () => {
    expect(parsePublicHostAccess(undefined)).toBe(true);
    expect(parsePublicHostAccess('')).toBe(true);
    expect(parsePublicHostAccess('TRUE')).toBe(true);
    expect(parsePublicHostAccess('false')).toBe(false);
    expect(parsePublicHostAccess('0')).toBe(false);
    expect(() => parsePublicHostAccess('sometimes')).toThrow();
  });

  it('refuses to start with an invalid public origin', async () => {
    const saved = process.env.PUBLIC_ORIGIN;
    process.env.PUBLIC_ORIGIN = 'http://scoreboard.example.com';

    try {
      await expect(startServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'tsb-bad-origin-')), quiet: true })).rejects.toThrow(
        /https/,
      );
    } finally {
      if (saved === undefined) delete process.env.PUBLIC_ORIGIN;
      else process.env.PUBLIC_ORIGIN = saved;
    }
  });
});

/* ------------------------------------------------------------------ */
/* Header helpers                                                      */
/* ------------------------------------------------------------------ */

describe('public request detection', () => {
  const origin = parsePublicOrigin(PUBLIC_ORIGIN);

  it('splits Host headers, including bracketed IPv6', () => {
    expect(hostParts('scoreboard.example.com')).toEqual({ host: PUBLIC_HOST, port: '' });
    expect(hostParts(`SCOREBOARD.EXAMPLE.COM:443`)).toEqual({ host: PUBLIC_HOST, port: '443' });
    expect(hostParts('[::1]:3000')).toEqual({ host: '[::1]', port: '3000' });
    expect(headerValue(['a', 'b'])).toBe('a');
  });

  it('only accepts the configured host and ignores X-Forwarded-Host', () => {
    expect(isPublicHostHeader(PUBLIC_HOST, origin)).toBe(true);
    expect(isPublicHostHeader(`${PUBLIC_HOST}:443`, origin)).toBe(true);
    expect(isPublicHostHeader(`${PUBLIC_HOST}:1234`, origin)).toBe(false);
    expect(isPublicHostHeader('127.0.0.1:3000', origin)).toBe(false);
    expect(isPublicRequest({ host: '127.0.0.1:3000', 'x-forwarded-host': PUBLIC_HOST }, origin)).toBe(false);
  });

  it('names exactly the host-only routes, nothing a spectator needs', () => {
    for (const path of ['/host', '/host/', '/HOST/extra', '/setup', '/teams', '/settings', '/api/links', '/api/backup']) {
      expect(isHostOnlyPath(path), path).toBe(true);
    }

    for (const path of ['/', '/results', '/display/1', '/field/1', '/bracket', '/api/state', '/api/health', '/logos/a.png']) {
      expect(isHostOnlyPath(path), path).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

describe('public HTTP access with PUBLIC_HOST_ACCESS=false', () => {
  let entry: Started;

  beforeAll(async () => {
    entry = await startWith(PUBLIC_ORIGIN, 'false');
  });

  const localHost = (): string => `127.0.0.1:${entry.server.port}`;

  it('refuses /host through the public hostname but keeps it on the local network', async () => {
    const publicResponse = await rawRequest(entry.server.port, { path: '/host', headers: { Host: PUBLIC_HOST } });
    expect(publicResponse.status).toBe(403);

    const local = await rawRequest(entry.server.port, { path: '/host', headers: { Host: localHost() } });
    expect(local.status).toBe(200);
    expect(local.body).toContain('Tournament Scoreboard');
  });

  it('blocks the alternative host pages from the public origin', async () => {
    for (const path of ['/setup', '/teams', '/settings']) {
      const publicResponse = await rawRequest(entry.server.port, { path, headers: { Host: PUBLIC_HOST } });
      expect(publicResponse.status, path).toBe(403);

      const local = await rawRequest(entry.server.port, { path, headers: { Host: localHost() } });
      expect(local.status, path).toBe(200);
    }
  });

  it('refuses direct admin API calls with a valid admin token', async () => {
    for (const path of [
      '/api/backup',
      '/api/links',
      '/api/system',
      '/api/logs',
      '/api/history',
      '/api/prune',
      '/api/restore',
      '/api/access/rotate',
      '/api/export/events.csv',
      '/api/export/tournament.json',
    ]) {
      const post = path === '/api/prune' || path === '/api/restore';

      const response = await rawRequest(entry.server.port, {
        path,
        method: post ? 'POST' : 'GET',
        headers: {
          Host: PUBLIC_HOST,
          Origin: PUBLIC_ORIGIN,
          'x-token': entry.adminToken,
          'content-type': 'application/json',
        },
        body: post ? '{}' : undefined,
      });

      expect(response.status, path).toBe(403);
    }
  });

  it('does not let a Cloudflare header escalate a local request', async () => {
    const response = await rawRequest(entry.server.port, {
      path: '/api/links',
      headers: {
        Host: localHost(),
        'x-token': entry.adminToken,
        'cf-connecting-ip': '1.2.3.4',
        'cf-ray': 'fake-ray',
      },
    });

    expect(response.status).toBe(403);
  });

  it('keeps the local host API working exactly as before', async () => {
    const response = await rawRequest(entry.server.port, { path: '/api/links', headers: { Host: localHost() } });
    expect(response.status).toBe(200);
    const body = parseBody<{ links: { purpose: string; token?: string }[] }>(response.body);
    expect(body.links.some((link) => link.purpose === 'host' && !!link.token)).toBe(true);
  });

  it('serves spectator state through the public origin without any control token', async () => {
    const response = await rawRequest(entry.server.port, {
      path: '/api/state',
      headers: { Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN },
    });

    expect(response.status).toBe(200);
    const state = parseBody<{ role: string; links: { adminOnly: boolean; token?: string }[] }>(response.body);
    expect(state.role).toBe('spectator');
    expect(state.links.some((link) => link.adminOnly || !!link.token)).toBe(false);
    expect(response.body).not.toContain(entry.adminToken);
  });

  it('downgrades even a valid admin token to a spectator on the public origin', async () => {
    const response = await rawRequest(entry.server.port, {
      path: '/api/state',
      headers: { Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN, 'x-token': entry.adminToken },
    });

    expect(response.status).toBe(200);
    const state = parseBody<{ role: string; links: { adminOnly: boolean }[] }>(response.body);
    expect(state.role).toBe('spectator');
    expect(state.links.some((link) => link.adminOnly)).toBe(false);
  });

  it('accepts the exact public pair and rejects unconfigured or mismatched ones', async () => {
    const status = async (headers: Record<string, string>): Promise<number> =>
      (await rawRequest(entry.server.port, { path: '/api/health', headers })).status;

    expect(await status({ Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN })).toBe(200);
    expect(await status({ Host: `${PUBLIC_HOST}:443`, Origin: PUBLIC_ORIGIN })).toBe(200);
    expect(await status({ Host: localHost(), Origin: `http://${localHost()}` })).toBe(200);
    expect(await status({ Host: PUBLIC_HOST, Origin: 'https://evil.example' })).toBe(403);
    expect(await status({ Host: localHost(), Origin: PUBLIC_ORIGIN })).toBe(403);
    expect(await status({ Host: 'evil.example', Origin: 'https://evil.example' })).toBe(403);
    expect(await status({ Host: PUBLIC_HOST, Origin: 'http://scoreboard.example.com' })).toBe(403);
  });

  it('still refuses a browser-labelled cross-site request', async () => {
    const response = await rawRequest(entry.server.port, {
      path: '/api/health',
      headers: {
        Host: PUBLIC_HOST,
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
      },
    });

    expect(response.status).toBe(403);
  });
});

describe('public HTTP access with PUBLIC_HOST_ACCESS=true', () => {
  let entry: Started;

  beforeAll(async () => {
    entry = await startWith(PUBLIC_ORIGIN, 'true');
  });

  it('allows the host page from the public origin', async () => {
    const response = await rawRequest(entry.server.port, {
      path: '/host',
      headers: { Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN },
    });

    expect(response.status).toBe(200);
    expect(response.body).toContain('Tournament Scoreboard');
  });

  it('still requires the admin token for host API calls', async () => {
    const anonymous = await rawRequest(entry.server.port, {
      path: '/api/links',
      headers: { Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN },
    });

    expect(anonymous.status).toBe(403);

    const authenticated = await rawRequest(entry.server.port, {
      path: '/api/links',
      headers: { Host: PUBLIC_HOST, Origin: PUBLIC_ORIGIN, 'x-token': entry.adminToken },
    });

    expect(authenticated.status).toBe(200);
  });
});

/* ------------------------------------------------------------------ */
/* WebSocket                                                           */
/* ------------------------------------------------------------------ */

const publicHeaders = { Origin: PUBLIC_ORIGIN, Host: PUBLIC_HOST };

const localHeaders = (port: number) => ({ Origin: `http://127.0.0.1:${port}` });

describe('public WebSocket access with PUBLIC_HOST_ACCESS=false', () => {
  let entry: Started;

  beforeAll(async () => {
    entry = await startWith(PUBLIC_ORIGIN, 'false');
  });

  it('accepts the public WSS origin but never grants loopback admin', async () => {
    const client = await connectSocket(entry.server.port, publicHeaders);

    try {
      expect(await client.role()).toBe('spectator');

      const pong = await (async () => {
        client.socket.send(JSON.stringify({ t: 'ping' }));

        return client.waitFor((message) => message.t === 'pong');
      })();

      expect(pong.t).toBe('pong');
    } finally {
      await client.close();
    }
  });

  it('refuses an unconfigured origin and a mismatched Host/Origin pair', async () => {
    expect(await canOpen(entry.server.port, { Origin: 'https://evil.example' })).toBe(false);
    expect(await canOpen(entry.server.port, { Host: PUBLIC_HOST, Origin: 'http://evil.example' })).toBe(false);
    expect(await canOpen(entry.server.port, { Origin: PUBLIC_ORIGIN, Host: `127.0.0.1:${entry.server.port}` })).toBe(
      false,
    );
  });

  it('keeps a local socket as admin', async () => {
    const client = await connectSocket(entry.server.port, localHeaders(entry.server.port));

    try {
      expect(await client.role()).toBe('admin');
    } finally {
      await client.close();
    }
  });

  it('downgrades an admin token presented through the public origin', async () => {
    const client = await connectSocket(entry.server.port, publicHeaders, { token: entry.adminToken });

    try {
      expect(await client.role()).toBe('spectator');
      expect(client.frames.some((frame) => frame.t === 'notify' && frame.code === 'FORBIDDEN')).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('synchronises and resyncs a public spectator like any other client', async () => {
    const client = await connectSocket(entry.server.port, publicHeaders);

    try {
      expect(await client.role()).toBe('spectator');
      client.frames.length = 0;
      entry.server.hub.forceResync();
      const state = await client.waitFor((message) => message.t === 'state');
      expect(state.t).toBe('state');

      // A reconnect after a drop asks for the same origin and gets a fresh hello.
      await client.close();
      const again = await connectSocket(entry.server.port, publicHeaders);

      try {
        expect(await again.role()).toBe('spectator');
      } finally {
        await again.close();
      }
    } finally {
      await client.close();
    }
  });
});

describe('public WebSocket access with PUBLIC_HOST_ACCESS=true', () => {
  let entry: Started;

  beforeAll(async () => {
    entry = await startWith(PUBLIC_ORIGIN, 'true');
  });

  it('honours the admin token from the public origin', async () => {
    const client = await connectSocket(entry.server.port, publicHeaders, { token: entry.adminToken });

    try {
      expect(await client.role()).toBe('admin');
    } finally {
      await client.close();
    }
  });

  it('honours an operator token only for its own field', async () => {
    const linksResponse = await rawRequest(entry.server.port, {
      path: '/api/links',
      headers: { Host: localHostFor(entry), 'x-token': entry.adminToken },
    });

    const links = parseBody<{ links: { purpose: string; token?: string }[] }>(linksResponse.body);
    const operatorToken = links.links.find((link) => link.purpose === 'field-1')?.token;
    expect(operatorToken).toBeTruthy();

    const client = await connectSocket(entry.server.port, publicHeaders, { token: operatorToken });

    try {
      const hello = await client.waitFor((message) => message.t === 'hello');

      if (hello.t !== 'hello') throw new Error('expected a hello frame');

      expect(hello.role).toBe('operator');
      expect(hello.tokenScope).toBe('1');
    } finally {
      await client.close();
    }
  });

  it('keeps the operator PIN enabled through the public origin', async () => {
    const host = await connectSocket(entry.server.port, localHeaders(entry.server.port), { token: entry.adminToken });
    let operatorToken: string | undefined;

    try {
      const set = await host.waitFor((message) => message.t === 'hello');
      expect(set.t).toBe('hello');
      host.socket.send(
        JSON.stringify({ t: 'cmd', requestId: 'set-pin', action: 'settings.update', payload: { patch: { operatorPin: '7314' } } }),
      );
      const ack = await host.waitFor((message) => message.t === 'ack' && message.requestId === 'set-pin');
      expect(ack.t === 'ack' && ack.ok).toBe(true);

      const linksResponse = await rawRequest(entry.server.port, {
        path: '/api/links',
        headers: { Host: localHostFor(entry), 'x-token': entry.adminToken },
      });

      const links = parseBody<{ links: { purpose: string; token?: string }[] }>(linksResponse.body);
      operatorToken = links.links.find((link) => link.purpose === 'field-1')?.token;
    } finally {
      await host.close();
    }

    expect(operatorToken).toBeTruthy();

    const withoutPin = await connectSocket(entry.server.port, publicHeaders, { token: operatorToken });

    try {
      expect(await withoutPin.role()).toBe('spectator');
    } finally {
      await withoutPin.close();
    }

    const withPin = await connectSocket(entry.server.port, publicHeaders, { token: operatorToken, pin: '7314' });

    try {
      expect(await withPin.role()).toBe('operator');
    } finally {
      await withPin.close();
    }
  });
});

function localHostFor(entry: Started): string {
  return `127.0.0.1:${entry.server.port}`;
}
