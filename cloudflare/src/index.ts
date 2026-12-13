/**
 * Public Sync Worker.
 *
 * Two surfaces, strictly separated:
 *
 *  - `POST /api/ingest` — authenticated, outbound-only writes from the local
 *    scoreboard PC. The bearer token is checked against a Worker secret.
 *  - `GET /api/state`, `GET /api/events`, `GET /ws` — unauthenticated, read-only
 *    public endpoints. No command or ingest capability is exposed here.
 *
 * Nothing in this Worker can initiate a connection to the local PC.
 */
import { TournamentDurableObject } from './durableObject';
import { authorize, errorResponse, HttpError, jsonResponse, readJson } from './http';
import {
  MAX_INGEST_BYTES,
  parseAfter,
  parseIngestEnvelope,
  parseLimit,
  parseSyncId,
  SchemaError,
} from './protocol';

export { TournamentDurableObject };

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function isPublicPath(path: string): boolean {
  return path === '/api/health' || path === '/api/state' || path === '/api/events' || path === '/ws';
}

function ingestStatus(code: string): number {
  if (code === 'NOT_CONFIGURED') return 503;
  if (code === 'UNAUTHORIZED') return 401;
  return 409;
}

export default {
  async fetch(request, env, _ctx): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (method === 'OPTIONS' && (path.startsWith('/api/') || path === '/ws')) {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      if (path === '/api/health' && method === 'GET') {
        return jsonResponse({ ok: true, service: 'openscoreboard-public-sync' }, 200, { publicRead: true });
      }

      if (path === '/api/ingest') {
        if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use POST for ingestion.');
        authorize(request, env.INGEST_TOKEN);
        const envelope = parseIngestEnvelope(await readJson(request, MAX_INGEST_BYTES));
        const stub = env.TOURNAMENT_MIRROR.getByName(envelope.syncId);
        const result = await stub.ingest(envelope);
        if (!result.ok) {
          return jsonResponse(
            {
              ok: false,
              code: result.code,
              error: result.message,
              currentSeq: result.currentSeq,
              needsSnapshot: result.needsSnapshot,
            },
            ingestStatus(result.code),
          );
        }
        return jsonResponse({
          ok: true,
          duplicate: result.duplicate,
          seq: result.seq,
          eventId: result.eventId,
          lastSeq: result.lastSeq,
          snapshotSeq: result.snapshotSeq,
          ...('count' in result ? { count: result.count } : {}),
        });
      }

      if (path === '/api/logos' && method === 'GET') {
        // The public mirror carries crest file names but no image files, so the
        // list is empty here, always. One hour of cache turns the answer into a
        // file the browser keeps: a reload then costs no request at all.
        return jsonResponse(
          { files: [], defaultFile: null, dir: '', exists: false },
          200,
          { publicRead: true, headers: { 'Cache-Control': 'public, max-age=3600' } },
        );
      }

      if (path === '/api/state' && method === 'GET') {
        const syncId = parseSyncId(url.searchParams.get('syncId'));
        const state = await env.TOURNAMENT_MIRROR.getByName(syncId).getState();
        return jsonResponse({ ok: true, ...state }, 200, { publicRead: true });
      }

      if (path === '/api/events' && method === 'GET') {
        const syncId = parseSyncId(url.searchParams.get('syncId'));
        const after = parseAfter(url.searchParams.get('after'));
        // `limit` is validated for old clients but no longer slices the answer:
        // one catch-up call returns the whole materialized state.
        parseLimit(url.searchParams.get('limit'));
        const result = await env.TOURNAMENT_MIRROR.getByName(syncId).getStateForCatchup(after);
        return jsonResponse({ ok: true, syncId, ...result }, 200, { publicRead: true });
      }

      if (path === '/ws' && method === 'GET') {
        if (request.headers.get('Upgrade') !== 'websocket') {
          throw new HttpError(426, 'UPGRADE_REQUIRED', 'A WebSocket upgrade is required.');
        }
        const syncId = parseSyncId(url.searchParams.get('syncId'));
        return await env.TOURNAMENT_MIRROR.getByName(syncId).fetch(request);
      }

      // Unknown API routes must never fall through to the static assets worker.
      if (path.startsWith('/api/')) {
        throw new HttpError(404, 'NOT_FOUND', 'Unknown endpoint.');
      }

      if (method !== 'GET' && method !== 'HEAD') {
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.');
      }

      // Older Assets builds redirected /public.html -> /public. Send anyone
      // still on that URL to the canonical root instead of showing a 404 page.
      if (path === '/public' || path === '/public/') {
        const target = new URL('/', request.url);
        target.search = url.search;
        return new Response(null, { status: 302, headers: { Location: `${target.pathname}${target.search}` } });
      }

      if (env.ASSETS) {
        // Only the public site is served. Hashed assets and the theme bootstrap
        // stay reachable; every navigation route renders public.html. The local
        // app's index.html is never served from the public Worker.
        const isAsset = path === '/theme-boot.js' || path.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(path);
        if (path === '/index.html' || !isAsset) {
          const publicUrl = new URL('/public.html', request.url);
          return await env.ASSETS.fetch(new Request(publicUrl, request));
        }
        return await env.ASSETS.fetch(request);
      }

      return new Response('Not found.', { status: 404 });
    } catch (error) {
      const response = error instanceof SchemaError
        ? errorResponse(new HttpError(400, 'INVALID_SCHEMA', error.message), { publicRead: isPublicPath(path) })
        : errorResponse(error, { publicRead: isPublicPath(path) });
      return response;
    }
  },
} satisfies ExportedHandler<Env>;
