/**
 * HTTP layer.
 *
 * Same authorisation rules as the WebSocket channel: everything reads through
 * `resolveScope`, and no endpoint trusts a client-supplied role. Host-only
 * endpoints are reachable from the host PC (loopback) or with the admin token
 * from the admin QR link.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { JsonValue, PublicState, JoinLink, SystemStatus } from '../../shared/types';
import { isString } from '../../shared/types';
import { backupFilename, eventsCsv, matchesCsv, participantsCsv, resultsCsv, tournamentJson } from '../../shared/exports';
import { scopeForDevice, type AccessControl, type SessionScope } from '../auth/access';
import type { TournamentStore } from '../store/store';
import { allowedHostsFor } from '../net/interfaces';
import {
  type PublicOrigin,
  type PublicAccessConfig,
  hostParts,
  isHostOnlyPath,
  isPublicOriginHeader,
  isPublicRequest,
} from '../net/publicAccess';
import { recentLogs } from '../util/log';
import { createHttpLimiters, rateLimitMiddleware } from './ratelimit';
import { qrPngDataUrl, qrSvg } from '../net/qr';
import { adminLinks, type LinkContext } from '../net/links';
import { listLogos, readLogo, type LogoFolder } from '../net/logos';
import { readSound } from '../net/sounds';
import type { WsHub } from '../network/hub';
import type { PublicSyncManager } from '../sync/manager';
import { buildPublicState } from '../network/publicState';
import { APP_VERSION } from '../store/store';

export interface HttpOptions {
  store: TournamentStore;
  access: AccessControl;
  hub: WsHub;
  clientDir: string;
  dataDir: string;
  /** The host's folder of team crests, and whether it is there. */
  logoFolder: LogoFolder;
  /** Absolute path to the host's sounds folder, or null when there is none. */
  soundFolder: string | null;
  getNetwork: () => PublicState['network'];
  linkContext: () => LinkContext;
  createBackupFile: (kind: 'manual' | 'auto' | 'pre-restore') => Promise<string>;
  restoreFromDocument: (document: JsonValue | undefined) => Promise<void>;
  port: () => number;
  /** Validated PUBLIC_ORIGIN / PUBLIC_HOST_ACCESS, read once at start-up. */
  publicAccess: PublicAccessConfig;
  /** Host-only control plane for the outbound public sync agent. */
  publicSync: PublicSyncManager;
  log: (message: string) => void;
}

export interface HttpHandle {
  app: Express;
}

export function createHttpServer(options: HttpOptions): HttpHandle {
  const { store, access, hub } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders());
  // Rate limiting is mounted before the body parser on purpose. `express.json`
  // reads the whole request into memory and parses it, so a 12 MB body costs
  // real CPU on an event loop shared with every WebSocket, the timer anchors and
  // the persistence writes -- refusing on headers alone means a flood or an
  // oversized body never gets that far.
  const limiters = createHttpLimiters();
  app.use(rateLimitMiddleware(limiters.check));
  // The one route that legitimately carries a big document is the backup
  // restore; its parser is mounted first and marks the request as read, so the
  // tighter default below skips it. Everything else is JSON commands and small
  // forms -- a 256 KB ceiling is far above anything legitimate (WS commands are
  // capped the same) and stops a LAN peer from feeding megabyte bodies to the
  // one event loop that also scores the hall.
  app.use('/api/restore', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '256kb' }));

  /**
   * Cross-site request defence.
   *
   * Loopback requests are granted admin without a token, which is the whole
   * point on the host PC -- but it also means any page open in a browser on the
   * host PC could reach an endpoint with a plain HTML form, because a form post
   * is a "simple" request that needs no preflight. Worse, a DNS-rebound page
   * (attacker.example resolving to 127.0.0.1) is *same-origin* for the browser,
   * so it can also read -- admin token, backups, exports included. Three
   * independent checks close both routes:
   *
   * 1. browsers label cross-site fetches (`Sec-Fetch-Site`);
   * 2. they send an Origin (or Referer) that has to match a hostname we
   *    actually answer on, anchored on the `Host` the request reached;
   * 3. a form cannot set `Content-Type: application/json` without a preflight.
   *
   * The anchor (1 + 2) guards **every** `/api` method, not only the mutating
   * ones: a rebound GET reads admin data just as a rebound POST would mutate
   * it, and `GET /api/links` answers with every control token. Check 3 only
   * makes sense for a body, so it stays an unsafe-method check.
   *
   * The hostname list comes from `allowedHostsFor(getNetwork())`, so it cannot
   * go stale: it holds exactly the addresses the join links and the QR codes
   * advertise.
   *
   * Deliberately permissive when *neither* Origin nor Referer is present: those
   * requests do not come from a browser page, so the tests and any scripted
   * administration keep working.
   */
  const allowedHosts = (): Set<string> => allowedHostsFor(options.getNetwork());

  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!request.path.startsWith('/api/')) {
      next();

      return;
    }

    if (crossSite(request, allowedHosts(), options.port(), options.publicAccess.origin)) {
      response
        .status(403)
        .json({ ok: false, code: 'FORBIDDEN', error: 'Cross-site requests are not accepted here.' });

      return;
    }

    if (isUnsafeMethod(request.method) && !jsonBody(request)) {
      response
        .status(403)
        .json({ ok: false, code: 'FORBIDDEN', error: 'Cross-site requests are not accepted here.' });

      return;
    }

    next();
  });

  /**
   * PUBLIC_HOST_ACCESS=false applies to the whole surface, not just navigation:
   * the management pages, their alternative routes and every admin-only API
   * endpoint are refused for a request that came through the public origin,
   * even when it carries a valid admin token. The check is on the validated
   * origin/Host pair, never on the socket address -- a tunnel's socket *is*
   * loopback, and treating it as the host PC would hand every visitor admin.
   */
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (
      !options.publicAccess.hostAccessAllowed &&
      isPublicRequest(request.headers, options.publicAccess.origin) &&
      isHostOnlyPath(request.path)
    ) {
      response
        .status(403)
        .json({ ok: false, code: 'FORBIDDEN', error: 'The host interface is not available through the public URL.' });

      return;
    }

    next();
  });

  const scopeFor = (request: Request): SessionScope => {
    const publicRequest = isPublicRequest(request.headers, options.publicAccess.origin);
    const headerToken = stringHeader(request.headers['x-token']);
    const queryToken = isString(request.query.token) ? request.query.token : null;
    const token = headerToken ?? queryToken;
    const resolved = access.resolveToken(token);
    // `?readonly=1` is a downgrade-only hint used by the display pages so a TV
    // browser on the host PC can never be granted control.
    const readOnly = request.query.readonly === '1' || request.query.readonly === 'true';

    if (readOnly) return access.spectator();

    if (resolved) {
      // A token is still a token, but "public Host access disabled" wins over
      // an admin token. Operator tokens are untouched: field control through
      // the tunnel must keep working.
      if (publicRequest && resolved.role === 'admin' && !options.publicAccess.hostAccessAllowed) {
        return access.spectator();
      }

      return resolved;
    }

    // No token through the public origin is a spectator, full stop. The socket
    // may be loopback because cloudflared is a local process; that fact belongs
    // to the host PC, not to the browser on the other side of the tunnel.
    if (publicRequest) return access.spectator();

    return scopeForDevice(access, {
      remote: request.socket.remoteAddress,
      publicRequest: false,
    });
  };

  const requireAdmin = (request: Request, response: Response, next: NextFunction): void => {
    const scope = scopeFor(request);

    if (scope.role !== 'admin') {
      response.status(403).json({ ok: false, code: 'FORBIDDEN', error: 'The host interface is required for this action.' });

      return;
    }

    // SAFETY: Express's Request type has no `scope`; this middleware is its only
    // writer and the admin handlers read it back, so the intersection names that
    // augmentation contract.
    (request as Request & { scope?: SessionScope }).scope = scope;
    next();
  };

  const publicState = (scope: SessionScope): PublicState =>
    buildPublicState({
      state: store.state,
      network: options.getNetwork(),
      scope,
      linkContext: options.linkContext,
    });

  /* ---------------- health & state ---------------- */

  app.get('/api/health', (_request, response) => {
    response.json({
      ok: true,
      app: 'tournament-scoreboard',
      version: APP_VERSION,
      uptimeSec: store.uptimeSec(),
      clients: hub.clientStats().total,
    });
  });

  app.get('/api/state', (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json(publicState(scopeFor(request)));
  });

  app.get('/api/network', (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json(options.getNetwork());
  });

  app.get('/api/system', requireAdmin, (_request, response) => {
    const status: SystemStatus = store.systemStatus();
    // The hub owns the wire count; the store's own number counts saves.
    status.messageCount = hub.messageCount;
    response.json(status);
  });

  app.get('/api/logs', requireAdmin, (request, response) => {
    const limit = Math.min(400, Math.max(10, Number(request.query.limit ?? 150) || 150));
    response.json({ lines: recentLogs(limit) });
  });

  app.get('/api/links', requireAdmin, (_request, response) => {
    const context = options.linkContext();
    const links: JoinLink[] = adminLinks(context);
    response.json({ links });
  });

  app.get('/api/history', requireAdmin, asyncRoute(async (request, response) => {
    const limit = Math.min(2000, Math.max(10, Number(request.query.limit ?? 400) || 400));
    const events = await store.adapter.loadEvents(limit);
    response.json({ events });
  }));

  /* ---------------- QR codes ---------------- */

  app.get('/api/qr', asyncRoute(async (request, response) => {
    const text = isString(request.query.text) ? request.query.text.slice(0, 300) : '';

    if (!text) {
      response.status(400).json({ ok: false, code: 'BAD_REQUEST', error: 'text is required' });

      return;
    }

    const size = Math.min(1024, Math.max(96, Number(request.query.size ?? 512) || 512));
    const format = request.query.format === 'svg' ? 'svg' : 'png';

    try {
      if (format === 'svg') {
        const svg = await qrSvg(text, { margin: 1 });
        response.type('image/svg+xml').setHeader('Cache-Control', 'public, max-age=86400').send(svg);

        return;
      }

      const dataUrl = await qrPngDataUrl(text, size, { margin: 1 });
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      response
        .type('image/png')
        .setHeader('Cache-Control', 'public, max-age=86400')
        .send(Buffer.from(base64, 'base64'));
    } catch {
      response.status(500).json({ ok: false, code: 'INTERNAL', error: 'Could not render that QR code.' });
    }
  }));

/* ---------------- team logos ---------------- */

  /**
   * What is in the host's logos folder.
   *
   * Read by the team library's picker and readable by a spectator: the crests
   * are on every screen, so the list is public. The folder path is included
   * because the only way to add a crest is to put a file in it, and a host who
   * cannot find the folder will conclude the feature is broken.
   */
  app.get('/api/logos', asyncRoute(async (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json(await listLogos(options.logoFolder));
  }));

  // The image bytes. Public for the same reason, and `readLogo` only ever serves
  // a name it would itself have listed, so this cannot become a file reader.
  app.get('/logos/:file', asyncRoute(async (request, response) => {
    const logo = await readLogo(options.logoFolder, String(request.params.file ?? ''));

    if (!logo) {
      response.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'That logo is not in the folder.' });

      return;
    }

    response
      .type(logo.contentType)
      // A crest is host-owned and can be replaced in place under the same name,
      // so it is revalidated rather than pinned for a day.
      .setHeader('Cache-Control', 'public, max-age=300')
      // An SVG opened directly must not be able to run anything.
      .setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .send(logo.body);
  }));

  /* ---------------- host sounds ---------------- */

  // The field operator plays the finish horn straight from this URL. Only a
  // plain audio file name from the host's folder is ever served, so the route
  // cannot be turned into a reader for anything else on the machine.
  app.get('/sounds/:file', asyncRoute(async (request, response) => {
    const sound = await readSound(options.soundFolder, String(request.params.file ?? ''));

    if (!sound) {
      response.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'That sound is not in the folder.' });

      return;
    }

    response
      .type(sound.contentType)
      // The host can replace the file under the same name between events.
      .setHeader('Cache-Control', 'no-store')
      .send(sound.body);
  }));

  /* ---------------- exports ---------------- */

  app.get('/api/export/results.csv', (_request, response) => {
    sendCsv(response, resultsCsv(store.state), 'results.csv');
  });
  app.get('/api/export/matches.csv', (_request, response) => {
    sendCsv(response, matchesCsv(store.state), 'match-history.csv');
  });
  app.get('/api/export/participants.csv', (_request, response) => {
    sendCsv(response, participantsCsv(store.state), 'participants.csv');
  });
  app.get('/api/export/events.csv', requireAdmin, (_request, response) => {
    const events = [...store.state.events].reverse();
    sendCsv(response, eventsCsv(events), 'event-history.csv');
  });
  app.get('/api/export/tournament.json', requireAdmin, (_request, response) => {
    response
      .type('application/json')
      .setHeader('Content-Disposition', `attachment; filename="${backupFilename('tournament-export')}"`)
      .send(tournamentJson(store.state));
  });

  /* ---------------- backup & restore ---------------- */

  app.get('/api/backup', requireAdmin, (_request, response) => {
    response
      .type('application/json')
      .setHeader('Content-Disposition', `attachment; filename="${backupFilename()}"`)
      .send(JSON.stringify(store.createBackup(), null, 2));
  });

  app.post('/api/backup', requireAdmin, asyncRoute(async (_request, response) => {
    const file = await options.createBackupFile('manual');
    response.json({ ok: true, file });
  }));

  app.post('/api/restore', requireAdmin, asyncRoute(async (request, response) => {
    try {
      await options.createBackupFile('pre-restore');
      await options.restoreFromDocument(request.body);
      hub.forceResync();
      response.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The file could not be read.';
      response.status(400).json({ ok: false, code: 'BAD_REQUEST', error: message });
    }
  }));

  app.post('/api/prune', requireAdmin, asyncRoute(async (_request, response) => {
    const removed = await store.pruneEventLog();
    response.json({ ok: true, removed });
  }));

  /**
   * Re-issue a control token. Used when a tablet is handed to another person or
   * a printed QR code goes missing; every client is resynced so the old link is
   * replaced everywhere at once.
   */
  app.post('/api/access/rotate', requireAdmin, asyncRoute(async (request, response) => {
    const kind = isString(request.body?.kind) ? request.body.kind : '';

    if (kind === 'admin') {
      const token = await access.rotateAdminToken();
      hub.forceResync();
      response.json({ ok: true, kind, token });

      return;
    }

    const fieldMatch = /^field-([1-9][0-9]*)$/.exec(kind);
    const fieldId = fieldMatch?.[1];

    if (fieldId) {
      if (!store.state.fields[fieldId]) {
        response
          .status(400)
          .json({ ok: false, code: 'BAD_REQUEST', error: 'That playing field does not exist.' });

        return;
      }

      const token = await access.rotateOperatorToken(fieldId);
      hub.forceResync();
      response.json({ ok: true, kind, token });

      return;
    }

    response
      .status(400)
      .json({ ok: false, code: 'BAD_REQUEST', error: 'kind must be admin or field-N (e.g. field-1)' });
  }));

  /* ---------------- public sync management (Host only) ---------------- */

  app.get('/api/public-sync/status', requireAdmin, (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json(options.publicSync.status());
  });

  app.post('/api/public-sync/config', requireAdmin, asyncRoute(async (request, response) => {
    // SAFETY: Express parsed the body with express.json; the manager validates
    // every field before persisting anything.
    const result = await options.publicSync.update(request.body as JsonValue);

    if (!result.ok) {
      response.status(400).json({ ok: false, error: result.error });

      return;
    }

    response.json({ ok: true, status: result.status });
  }));

  app.post('/api/public-sync/snapshot', requireAdmin, (_request, response) => {
    options.publicSync.triggerSnapshot();
    response.json({ ok: true, status: options.publicSync.status() });
  });

  app.post('/api/public-sync/stop', requireAdmin, asyncRoute(async (_request, response) => {
    response.json({ ok: true, status: await options.publicSync.stop() });
  }));

  /* ---------------- static client ---------------- */

  const indexHtml = join(options.clientDir, 'index.html');
  const hasClient = existsSync(indexHtml);

  if (hasClient) {
    app.use(
      express.static(options.clientDir, {
        index: false,
        etag: true,
        maxAge: '7d',
        setHeaders: (response, path) => {
          // The shell and the service worker must never be cached aggressively
          // or a phone would keep running last week's UI.
          if (path.endsWith('sw.js') || path.endsWith('index.html') || path.endsWith('manifest.webmanifest')) {
            response.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
  }

  app.get('/api/*', (_request, response) => {
    response.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Unknown endpoint.' });
  });

  app.get('*', (request, response) => {
    if (!hasClient) {
      response
        .status(503)
        .type('text/plain')
        .send(
          'The web interface has not been built yet.\nRun "npm run build" (or "npm run dev" while developing) and reload.',
        );

      return;
    }

    if (looksLikeFile(request.path)) {
      response.status(404).type('text/plain').send('Not found');

      return;
    }

    response.setHeader('Cache-Control', 'no-cache');
    response.sendFile(indexHtml);
  });

  // Last-resort error handler: never leak a stack trace to a browser on the LAN.
  app.use((error: Error, _request: Request, response: Response, next: NextFunction) => {
    options.log(`http error: ${error.message}`);

    if (response.headersSent) {
      // Nothing is left to send, but the socket must not hang either: handing
      // the error on lets Express close it, without leaking this file's body.
      next(error);

      return;
    }

    response.status(500).json({ ok: false, code: 'INTERNAL', error: 'The server could not handle that request.' });
  });

  return { app };
}

function sendCsv(response: Response, content: string, filename: string): void {
  response
    .type('text/csv; charset=utf-8')
    .setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    .send(`\uFEFF${content}`);
}

function isUnsafeMethod(method: string): boolean {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}

/**
 * Express 4 does not catch a rejected promise from an async handler, so a
 * failure inside one surfaces as an unhandled rejection rather than the error
 * response the host sees. Forwarding to `next()` routes it into the error
 * handler at the bottom of the stack instead.
 */
function asyncRoute(
  handler: (request: Request, response: Response, next: NextFunction) => Promise<void>,
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    handler(request, response, next).catch(next);
  };
}

/**
 * True when the request looks like it was initiated by another site.
 *
 * `Sec-Fetch-Site` is definitive when present (every current browser sends it).
 * Below that, the check is anchored on a list of hostnames this server actually
 * answers on -- loopback, every local IP, the mDNS name and this machine's own
 * hostname -- and *not* on the `Host` header the request claims.
 *
 * That distinction is the whole defence. Comparing `Origin` against `Host` looks
 * equivalent but is not: under DNS rebinding an attacker's page is served from
 * its own origin while resolving to this machine, so it sends
 * `Host: attacker.example` *and* `Origin: http://attacker.example` and the two
 * agree perfectly. The response is then granted admin, because loopback requests
 * are admin without a token. Validating `Host` against a list we control cannot
 * be spoofed that way, and costs nothing: the list is the set of addresses we
 * hand out in the join links in the first place.
 */
/**
 * The Host/Origin/Referer anchor of the cross-site defence: true when a
 * browser-sent header names a site this server does not answer for. Method
 * independent -- reading admin data from a rebound page is as bad as mutating
 * through one. Deliberately permissive when neither Origin nor Referer is
 * present, because such a request cannot have come from a browser page.
 */
function crossSite(
  request: Request,
  allowedHosts: Set<string>,
  port: number,
  publicOrigin: PublicOrigin | null,
): boolean {
  const site = stringHeader(request.headers['sec-fetch-site']);

  if (site && site !== 'same-origin' && site !== 'none') return true;

  // HTTP/1.1 requires `Host`. Without one there is nothing to anchor on.
  const hostHeader = stringHeader(request.headers.host);

  if (!hostHeader) return true;
  const { host, port: hostPort } = hostParts(hostHeader);

  // The public hostname is not a LAN address, but it is a name the operator
  // configured explicitly -- so it is now part of the list of hosts we answer
  // for. Cloudflare terminates HTTPS and forwards plain HTTP to us, which is
  // why the local port check below must not be applied to this branch: the
  // public authority has no port (or the default 443).
  if (publicOrigin && host === publicOrigin.host && (hostPort === '' || hostPort === '443')) {
    const publicOriginHeader = stringHeader(request.headers.origin);

    if (publicOriginHeader) return publicOriginHeader !== publicOrigin.origin;

    const publicReferer = stringHeader(request.headers.referer);

    if (publicReferer) {
      try {
        return new URL(publicReferer).origin !== publicOrigin.origin;
      } catch {
        return true;
      }
    }

    // No Origin or Referer: a script, not a browser page. The host gate below
    // still decides whether it may reach a host-only route.
    return false;
  }

  // An absent port means the default for the scheme, which is not us unless the
  // server really is listening there.
  if (hostPort !== '' && hostPort !== String(port)) return true;

  if (!allowedHosts.has(host)) return true;

  // The canonical `host[:port]` this request was addressed to, once the Host
  // header has been validated. Origin and Referer are compared against *this*,
  // never against the raw header, so the two sides are normalised the same way.
  const authority = hostPort === '' ? host : `${host}:${hostPort}`;

  const origin = stringHeader(request.headers.origin);

  if (origin) {
    // A public origin paired with a local Host is an inconsistent pair: it
    // either means a misconfigured tunnel or an attempt to smuggle the public
    // identity onto a request that should stay local. Fail closed.
    if (isPublicOriginHeader(origin, publicOrigin)) return true;

    return origin !== `http://${authority}` && origin !== `https://${authority}`;
  }

  const referer = stringHeader(request.headers.referer);

  if (referer) {
    try {
      const url = new URL(referer);
      const expected = request.protocol === 'https' ? 'https' : 'http';

      if (url.host !== authority) return true;

      if (url.protocol.replace(':', '') !== expected) return true;
    } catch {
      return true;
    }
  }

  return false;
}

/**
 * The form half of the defence, and the only part that is method-specific: a
 * form can post without either header on older browsers, but it still cannot
 * claim a JSON content type without triggering a preflight. A GET carries no
 * body, so this never applies to one.
 */
function jsonBody(request: Request): boolean {
  const contentType = stringHeader(request.headers['content-type']) ?? '';

  return contentType.toLowerCase().includes('application/json');
}

/**
 * Everything here is served from the host PC over the venue LAN, and nothing is
 * ever fetched from the internet. A tight policy says so out loud: no inline
 * script (the theme bootstrap lives in `public/theme-boot.js`), no framing, no
 * plugins. `style-src` needs `unsafe-inline` because the bracket layout is
 * positioned with inline style attributes.
 */
function securityHeaders() {
  const csp = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "connect-src 'self' ws: wss:",
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
  ].join('; ');

  return (_request: Request, response: Response, next: NextFunction): void => {
    response.setHeader('Content-Security-Policy', csp);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    // Control tokens live in the URL fragment, but the HTTP layer also accepts
    // them as a query parameter; never let one leak through a Referer header.
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  };
}

function looksLikeFile(path: string): boolean {
  const last = path.split('/').pop() ?? '';

  return last.includes('.') && !last.startsWith('.');
}

function stringHeader(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;

  return value ?? null;
}
