/** Host-side configuration and controls for the outbound Public Sync agent. */
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonValue } from '../src/shared/types';
import { AccessControl } from '../src/backend/auth/access';
import { startServer, type RunningServer } from '../src/backend/index';
import {
  buildPublicSyncConfig,
  loadPublicSyncSettings,
  savePublicSyncSettings,
  validatePublicSyncPatch,
  type PublicSyncSettings,
} from '../src/backend/sync/config';
import { PublicSyncManager } from '../src/backend/sync/manager';
import { updateScore } from '../src/backend/tournament/scoring';
import { createQuickTournament } from './helpers';
import { adminCtx, createTestStore } from './helpers';

const ENDPOINT = 'https://public.example.com/api/ingest';

const TOKEN = 'ingest-secret-value';

const cleanups: Array<() => void> = [];

const servers: RunningServer[] = [];

function dir(label: string): string {
  const path = mkdtempSync(join(tmpdir(), `tsb-sync-mgmt-${label}-`));
  cleanups.push(() => {
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {
      /* Windows may hold a file briefly */
    }
  });

  return path;
}

afterAll(async () => {
  for (const server of servers.splice(0)) await server.close();

  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('public sync configuration', () => {
  it('persists non-secret settings and validates patches strictly', async () => {
    const dataDir = dir('config');
    const settings = { enabled: true, endpoint: ENDPOINT, tournamentId: 'hall-1' };
    await savePublicSyncSettings(dataDir, settings);
    expect(await loadPublicSyncSettings(dataDir)).toEqual(settings);
    expect(readFileSync(join(dataDir, 'public-sync.json'), 'utf8')).not.toContain(TOKEN);

    expect(validatePublicSyncPatch({ enabled: false }).ok).toBe(true);
    expect(validatePublicSyncPatch({ endpoint: 'http://insecure.example/api/ingest' }).ok).toBe(false);
    expect(validatePublicSyncPatch({ tournamentId: 'Bad_ID' }).ok).toBe(false);
    expect(validatePublicSyncPatch({ token: 42 }).ok).toBe(false);
    expect(validatePublicSyncPatch({ mystery: true }).ok).toBe(false);
  });

  it('keeps the credential in the existing secure store, not in settings or a backup', async () => {
    const dataDir = dir('secret');
    const access = new AccessControl(dataDir);
    await access.load();
    await access.setPublicSyncToken(TOKEN);
    expect(access.publicSyncToken).toBe(TOKEN);
    const accessFile = readFileSync(join(dataDir, 'access.json'), 'utf8');
    expect(accessFile).toContain('publicSyncToken');

    await savePublicSyncSettings(dataDir, { enabled: true, endpoint: ENDPOINT, tournamentId: 'hall-1' });
    const settingsFile = readFileSync(join(dataDir, 'public-sync.json'), 'utf8');
    expect(settingsFile).not.toContain(TOKEN);
    // SAFETY: the file was written by savePublicSyncSettings just above.
    const persisted = JSON.parse(settingsFile) as PublicSyncSettings;
    expect(buildPublicSyncConfig(persisted, access.publicSyncToken).token).toBe(TOKEN);
  });

  it('applies Host controls without changing the local tournament', async () => {
    const harness = await createTestStore('sync-controls');
    createQuickTournament(harness.store, { participants: 4 });
    const access = new AccessControl(harness.dir);
    await access.load();
    const sent: string[] = [];

    const manager = new PublicSyncManager(
      harness.dir,
      access,
      harness.store,
      () => undefined,
      // SAFETY: the stub implements the fetch signature used by the agent.
      (async (input: RequestInfo | URL) => {
        sent.push(String(input));

        return new Response(JSON.stringify({ ok: true, duplicate: false }), { status: 200 });
      }) as typeof fetch,
    );

    await manager.load();
    expect(manager.status().enabled).toBe(false);

    const enabled = await manager.update({ enabled: true, endpoint: ENDPOINT, tournamentId: 'hall-1', token: TOKEN });
    expect(enabled.ok).toBe(true);
    const status = manager.status();
    expect(status.enabled).toBe(true);
    expect(status.publishing).toBe(true);
    expect(status.tokenSet).toBe(true);
    expect(JSON.stringify(status)).not.toContain(TOKEN);

    manager.triggerSnapshot();
    const match = Object.values(harness.store.state.matches)[0];

    if (!match) throw new Error('fixture has no match');
    harness.store.apply(
      (state, ctx, mut) => updateScore(state, match, 'A', 1, ctx, mut),
      adminCtx(harness.store),
    );
    expect(harness.store.state.matches[match.id]?.scoreA).toBe(1);

    await manager.update({ enabled: false });
    expect(manager.status().publishing).toBe(false);
    const stopped = await manager.stop();
    expect(stopped.enabled).toBe(false);
    expect(stopped.pending).toBe(0);
    expect(harness.store.state.matches[match.id]?.scoreA).toBe(1);
    expect(sent.length).toBeGreaterThan(0);
    manager.close();
    await harness.dispose();
  });
});

describe('public sync Host API', () => {
  async function request(port: number, method: string, path: string, token: string, body?: JsonValue) {
    const headers = { 'x-token': token, 'content-type': 'application/json' };

    return new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path,
          method,
          headers,
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            text += chunk;
          });
          response.on('end', () => resolve({ status: response.statusCode ?? 0, body: text }));
        },
      );

      req.on('error', reject);

      if (body) req.end(JSON.stringify(body));
      else req.end();
    });
  }

  it('serves status, config, snapshot and stop only to the Host', async () => {
    const dataDir = dir('http');
    const clientDir = dir('http-client');
    writeFileSync(join(clientDir, 'index.html'), '<!doctype html><title>Tournament Scoreboard</title>');
    const server = await startServer({ port: 0, dataDir, clientDir, quiet: true, allowMultiple: true });
    servers.push(server);
    const token = /#t=([^&]+)/.exec(server.ready.adminUrl)?.[1] ?? '';

    const health = await request(server.port, 'GET', '/api/public-sync/status', token);
    expect(health.status).toBe(200);
    // SAFETY: the status route returns the documented PublicSyncStatus object.
    const initial = JSON.parse(health.body) as { enabled: boolean; tokenSet: boolean };
    expect(initial.enabled).toBe(false);
    expect(initial.tokenSet).toBe(false);
    expect(health.body).not.toContain(TOKEN);

    const anonymous = await request(server.port, 'GET', '/api/public-sync/status', '');
    expect(anonymous.status).toBe(200); // loopback is admin; the token is not required here

    const foreign = await request(server.port, 'GET', '/api/public-sync/status?x=1', '');
    expect(foreign.status).toBe(200);

    const publicOrigin = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: server.port,
          path: '/api/public-sync/status',
          headers: { host: 'scoreboard.example.com' },
        },
        (response) => {
          response.resume();
          response.on('end', () => resolve(response.statusCode ?? 0));
        },
      );

      req.on('error', reject);
      req.end();
    });

    expect(publicOrigin).toBe(403); // public origin must never reach Host settings
    expect(foreign.status).toBe(200);

    const configured = await request(server.port, 'POST', '/api/public-sync/config', token, {
      enabled: true,
      endpoint: ENDPOINT,
      tournamentId: 'hall-1',
      token: TOKEN,
    });

    expect(configured.status).toBe(200);
    // SAFETY: the endpoint returns the documented wrapper around its status.
    const after = JSON.parse(configured.body) as { status: { enabled: boolean; tokenSet: boolean } };
    expect(after.status.enabled).toBe(true);
    expect(after.status.tokenSet).toBe(true);
    expect(configured.body).not.toContain(TOKEN);

    const snapshot = await request(server.port, 'POST', '/api/public-sync/snapshot', token, {});
    expect(snapshot.status).toBe(200);
    const stopped = await request(server.port, 'POST', '/api/public-sync/stop', token, {});
    expect(stopped.status).toBe(200);
    // SAFETY: the stop endpoint returns the same documented status wrapper.
    const stoppedBody = JSON.parse(stopped.body) as { status: { enabled: boolean } };
    expect(stoppedBody.status.enabled).toBe(false);

    // Local scoring still works with publishing stopped.
    createQuickTournament(server.store, { participants: 4 });
    const match = Object.values(server.store.state.matches)[0];

    if (!match) throw new Error('fixture has no match');
    server.store.apply((state, ctx, mut) => updateScore(state, match, 'A', 1, ctx, mut), adminCtx(server.store));
    expect(server.store.state.matches[match.id]?.scoreA).toBe(1);
  });
});
