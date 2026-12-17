/**
 * Public Sync Agent tests.
 *
 * Everything runs offline against a real TournamentStore and a real SQLite
 * outbox in a temp directory. The network is replaced by an injectable fetch,
 * so "internet unavailable" and "Cloudflare unavailable" are exact, not mocked
 * by assumptions about DNS.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPublicSyncConfig, type PublicSyncConfig } from '../src/backend/sync/config';
import { PublicSyncAgent } from '../src/backend/sync/agent';
import { PublicOutbox } from '../src/backend/sync/outbox';
import { buildPublicSnapshot } from '../src/shared/publicSync';
// The Worker validator is imported directly so the two projects cannot drift.
import { parseIngestEnvelope as parseCloudflareEnvelope } from '../cloudflare/src/protocol';
import type { PublicEnvelope } from '../src/shared/publicSync';
import type { TournamentStore } from '../src/backend/store/store';
import { updateScore } from '../src/backend/tournament/scoring';
import { parkFieldRun } from '../src/backend/tournament/fieldRuns';
import { adminCtx, createQuickTournament, createTestStore, run, type TestStore } from './helpers';

const TOKEN = 'local-secret-token-123';

const ENDPOINT = 'https://sync.example.com/api/ingest';

const TOURNAMENT_ID = 'hall-1';

function testConfig(): PublicSyncConfig {
  return {
    enabled: true,
    endpoint: ENDPOINT,
    tournamentId: TOURNAMENT_ID,
    token: TOKEN,
    retryBaseMs: 5,
    retryMaxMs: 20,
  };
}

const openStores: TestStore[] = [];

const cleanups: Array<() => void> = [];

function temporaryDir(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `tsb-sync-${label}-`));
  cleanups.push(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* Windows may hold a file briefly */
    }
  });

  return dir;
}

async function setup(
  label: string,
  fetchImpl: typeof fetch,
  logs: string[] = [],
  options: { coalesceMs?: number } = {},
) {
  const harness = await createTestStore(label);
  openStores.push(harness);
  createQuickTournament(harness.store, { participants: 8 });
  const outbox = PublicOutbox.open(join(harness.dir, 'public-sync.sqlite'));

  if (!outbox) throw new Error('node:sqlite is required for these tests');
  cleanups.push(() => {
    try {
      outbox.close();
    } catch {
      /* already closed by the test */
    }
  });

  const agent = new PublicSyncAgent({
    config: testConfig(),
    store: harness.store,
    outbox,
    fetchImpl,
    log: (message) => logs.push(message),
    retryBaseMs: 5,
    retryMaxMs: 20,
    coalesceMs: options.coalesceMs,
  });

  return { ...harness, outbox, agent, logs };
}

interface AckFixture {
  ok?: boolean;
  duplicate?: boolean;
  lastSeq?: number;
  code?: string;
  needsSnapshot?: boolean;
  currentSeq?: number;
}

function parseSent(raw: BodyInit | null | undefined): PublicEnvelope {
  // SAFETY: the stub only receives bodies the agent produced with JSON.stringify.
  return JSON.parse(String(raw)) as PublicEnvelope;
}

function sentEvents(envelopes: PublicEnvelope[]): Array<{ seq: number }> {
  const out: Array<{ seq: number }> = [];

  for (const envelope of envelopes) {
    if (envelope.kind === 'snapshot') out.push({ seq: envelope.seq });
    else if (envelope.kind === 'batch') for (const event of envelope.events) out.push({ seq: event.seq });
    else out.push({ seq: envelope.seq });
  }

  return out;
}

function ack(overrides: AckFixture = {}): Response {
  return new Response(JSON.stringify({ ok: true, duplicate: false, lastSeq: 1, ...overrides }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function scoreOnce(store: TournamentStore): string {
  const match = Object.values(store.state.matches).find(
    (candidate) => candidate.participantAId && candidate.participantBId && candidate.state !== 'FINISHED',
  );

  if (!match) throw new Error('test fixture has no playable match');
  store.apply((state, ctx, mut) => updateScore(state, match, 'A', 1, ctx, mut), adminCtx(store));

  return match.id;
}

async function waitForDue(outbox: PublicOutbox): Promise<void> {
  // Timers are unref'd and short; make the next row due without sleeping.
  const item = outbox.nextPending(Number.MAX_SAFE_INTEGER);

  if (item) outbox.markFailed(item.seq, item.attempts, 0);
}

afterEach(async () => {
  for (const harness of openStores.splice(0)) {
    await harness.dispose();
  }

  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('configuration', () => {
  it('is disabled by default and ignores incomplete settings', () => {
    const config = loadPublicSyncConfig({});
    expect(config.enabled).toBe(false);
    expect(loadPublicSyncConfig({ PUBLIC_SYNC_ENABLED: 'false', PUBLIC_SYNC_TOKEN: 'x' }).enabled).toBe(false);
  });

  it('requires HTTPS, an ingest endpoint, a tournament id and a credential', () => {
    const base = { PUBLIC_SYNC_ENABLED: 'true' };
    expect(() => loadPublicSyncConfig(base)).toThrow(/ENDPOINT/);
    expect(() => loadPublicSyncConfig({ ...base, PUBLIC_SYNC_ENDPOINT: 'http://sync.example.com/api/ingest' })).toThrow(
      /https/,
    );
    expect(() =>
      loadPublicSyncConfig({
        ...base,
        PUBLIC_SYNC_ENDPOINT: ENDPOINT,
        PUBLIC_SYNC_TOURNAMENT_ID: 'hall-1',
      }),
    ).toThrow(/TOKEN/);
    expect(() =>
      loadPublicSyncConfig({
        ...base,
        PUBLIC_SYNC_ENDPOINT: `${ENDPOINT}?x=1`,
        PUBLIC_SYNC_TOURNAMENT_ID: 'hall-1',
        PUBLIC_SYNC_TOKEN: TOKEN,
      }),
    ).toThrow(/query/);

    const valid = loadPublicSyncConfig({
      ...base,
      PUBLIC_SYNC_ENDPOINT: ENDPOINT,
      PUBLIC_SYNC_TOURNAMENT_ID: 'HALl-1',
      PUBLIC_SYNC_TOKEN: TOKEN,
    });

    expect(valid.enabled).toBe(true);
    expect(valid.tournamentId).toBe('hall-1');
  });
});

describe('public projection allowlist', () => {
  it('carries every parked tournament as a named view', async () => {
    const harness = await createTestStore('projection-views');
    openStores.push(harness);
    createQuickTournament(harness.store, { participants: 4 });
    const firstId = harness.store.state.tournament?.id ?? '';

    run(harness.store, adminCtx(harness.store), (state, ctx, mut) => {
      parkFieldRun(state, '1', mut, ctx.now);
    });
    createQuickTournament(harness.store, { participants: 4, name: 'Second' });
    run(harness.store, adminCtx(harness.store), (state, ctx, mut) => {
      parkFieldRun(state, '2', mut, ctx.now);
    });

    const snapshot = buildPublicSnapshot(harness.store.state, 1000);
    const keys = snapshot.views?.map((view) => view.key) ?? [];

    expect(snapshot.views?.length).toBe(2);
    expect(keys).toContain(firstId);
    expect(snapshot.views?.map((view) => view.name)).toContain('Second');
    expect(snapshot.views?.every((view) => view.participants.length === 4)).toBe(true);
  });

  it('exposes only explicit fields and drops internal data', async () => {
    const harness = await createTestStore('projection');
    openStores.push(harness);
    createQuickTournament(harness.store, { participants: 8 });
    snapshotSettingsSecrets(harness.store);
    const snapshot = buildPublicSnapshot(harness.store.state, 1000);
    const text = JSON.stringify(snapshot);

    for (const forbidden of [
      'operatorPinSet',
      'advertisedHost',
      'controlledBy',
      'savedTournaments',
      'teamLibrary',
      'saved setups',
      'secret',
    ]) {
      expect(text, forbidden).not.toContain(forbidden);
    }

    expect(snapshot.settings).not.toHaveProperty('port');
    expect(snapshot.settings).not.toHaveProperty('operatorPinSet');
    expect(snapshot.fields[0]).not.toHaveProperty('controlledBy');
    expect(snapshot.participants[0]).not.toHaveProperty('players');
    expect(snapshot.matches[0]).not.toHaveProperty('history');
    expect(snapshot.matches[0]).not.toHaveProperty('note');

    for (const event of snapshot.events) {
      expect(event).not.toHaveProperty('actor');
      expect(event).not.toHaveProperty('data');
    }
  });

  it('publishes the website display choice independently of the hall display', async () => {
    const harness = await createTestStore('public-screen-projection');
    openStores.push(harness);
    harness.store.state.settings.displayScreen = 'clock';
    harness.store.state.settings.publicDisplayScreen = 'results';

    const snapshot = buildPublicSnapshot(harness.store.state, 1000);
    expect(snapshot.settings.displayScreen).toBe('clock');
    expect(snapshot.settings.publicDisplayScreen).toBe('results');
  });

  it('publishes the website language apart from the hall language', async () => {
    const harness = await createTestStore('public-language-projection');
    openStores.push(harness);
    harness.store.state.settings.language = 'en';
    harness.store.state.settings.publicLanguage = 'de';

    expect(buildPublicSnapshot(harness.store.state, 1000).settings.language).toBe('de');

    // Null hands the website back to the hall's own language.
    harness.store.state.settings.publicLanguage = null;
    expect(buildPublicSnapshot(harness.store.state, 1000).settings.language).toBe('en');
  });

  it('publishes group names with the tables they title', async () => {
    const harness = await createTestStore('custom-groups-projection');
    openStores.push(harness);
    createQuickTournament(harness.store, { participants: 2 });
    const state = harness.store.state;

    if (state.tournament) state.tournament.format = 'custom-tournament';
    state.custom = {
      groups: { g1: { id: 'g1', name: 'Group A', teamIds: ['p1', 'p2'], fieldId: '1' } },
      groupOrder: ['g1'],
      tables: {
        g1: [
          {
            teamId: 'p1',
            played: 1,
            won: 1,
            drawn: 0,
            lost: 0,
            goalsFor: 5,
            goalsAgainst: 2,
            goalDiff: 3,
            points: 3,
            rank: 1,
            status: 'open',
            note: null,
          },
        ],
      },
      rankings: {},
      places: [],
      issues: [],
      tieBreaks: [],
      manualOrders: {},
    };

    const snapshot = buildPublicSnapshot(state, 1000);
    expect(snapshot.standings?.groupOrder).toEqual(['g1']);
    expect(snapshot.standings?.groups[0]?.name).toBe('Group A');
    expect(snapshot.standings?.groups[0]?.fieldId).toBe('1');
    expect(snapshot.standings?.tables['g1']?.[0]?.points).toBe(3);
  });
});

/** Put a non-public string into settings; it must not reach the projection. */
function snapshotSettingsSecrets(store: TournamentStore): void {
  Object.assign(store.state.settings, { savedTournaments: 'saved setups', secret: 'secret-value' });
}

describe('durable outbox', () => {
  it('survives close and reopen, and acks are durable', async () => {
    const dir = temporaryDir('outbox');
    const file = join(dir, 'public-sync.sqlite');
    const first = PublicOutbox.open(file);

    if (!first) throw new Error('node:sqlite unavailable');

    const queued = first.enqueue(
      { kind: 'event', changes: { events: [{ seq: 1, ts: 1, type: 'TEST', fieldId: null, matchId: null, message: 'x' }] } },
      TOURNAMENT_ID,
      1000,
    );

    expect(queued.envelope.kind === 'event' ? queued.envelope.eventId : '').toBe(`${TOURNAMENT_ID}:${queued.seq}`);
    first.close();

    const reopened = PublicOutbox.open(file);

    if (!reopened) throw new Error('node:sqlite unavailable');
    expect(reopened.count()).toBe(1);
    const pending = reopened.nextPending(Date.now());
    expect(pending?.envelope.kind).toBe('event');
    reopened.markAcked(queued.seq);
    expect(reopened.count()).toBe(0);
    expect(reopened.lastAckedSeq()).toBe(queued.seq);
    reopened.close();
  });
});

describe('PublicSyncAgent', () => {
  it('keeps scoring with no internet and leaves the event queued', async () => {
    const logs: string[] = [];

    const { store, outbox, agent } = await setup(
      'offline',
      async () => {
        throw new Error('ENOTFOUND');
      },
      logs,
    );

    agent.start();
    expect(await agent.flush()).toBe(0);
    const before = outbox.count();
    const matchId = scoreOnce(store);
    expect(store.state.matches[matchId]?.scoreA).toBe(1);
    expect(outbox.count()).toBeGreaterThan(before);
    expect(logs.some((line) => line.includes('network request failed'))).toBe(true);
    agent.stop();
  });

  it('retries a Cloudflare outage with backoff and acks on recovery', async () => {
    let available = false;

    const { outbox, agent } = await setup('cf-down', async () =>
      available ? ack() : new Response('{"ok":false}', { status: 503 }),
    );

    agent.start();
    expect(await agent.flush()).toBe(0);
    expect(outbox.count()).toBe(1);
    available = true;
    await waitForDue(outbox);
    expect(await agent.flush()).toBeGreaterThan(0);
    expect(outbox.count()).toBe(0);
    agent.stop();
  });

  it('sends pending events after an application restart with a new agent', async () => {
    const dir = temporaryDir('restart');
    const harness = await createTestStore('restart');
    openStores.push(harness);
    createQuickTournament(harness.store, { participants: 8 });
    const file = join(dir, 'public-sync.sqlite');
    const firstOutbox = PublicOutbox.open(file);

    if (!firstOutbox) throw new Error('node:sqlite unavailable');

    const firstAgent = new PublicSyncAgent({
      config: testConfig(),
      store: harness.store,
      outbox: firstOutbox,
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });

    firstAgent.start();
    await firstAgent.flush();
    scoreOnce(harness.store);
    expect(firstOutbox.count()).toBeGreaterThan(1);
    firstAgent.stop();
    firstOutbox.close();

    const sent: PublicEnvelope[] = [];
    const secondOutbox = PublicOutbox.open(file);

    if (!secondOutbox) throw new Error('node:sqlite unavailable');

    const secondAgent = new PublicSyncAgent({
      config: testConfig(),
      store: harness.store,
      outbox: secondOutbox,
      fetchImpl: async (_url, init) => {
        sent.push(parseSent(init?.body));

        return ack();
      },
    });

    secondAgent.start();
    expect(await secondAgent.flush()).toBeGreaterThan(0);
    expect(secondOutbox.count()).toBe(0);
    const snapshot = sent.find((envelope) => envelope.kind === 'snapshot');
    expect(snapshot).toBeDefined();

    if (snapshot?.kind === 'snapshot') {
      expect(snapshot.state.matches.some((match) => match.scoreA >= 1)).toBe(true);
    }

    secondAgent.stop();
    secondOutbox.close();
  });

  it('treats a duplicate acknowledgement as durable success', async () => {
    const { outbox, agent } = await setup('duplicate', async () => ack({ duplicate: true }));
    agent.start();
    expect(await agent.flush()).toBeGreaterThan(0);
    expect(outbox.count()).toBe(0);
    agent.stop();
  });

  it('delivers events in strict sequence with the correct prevSeq chain', async () => {
    const sent: PublicEnvelope[] = [];
    let available = false;

    const { store, outbox, agent } = await setup('ordering', async (_url, init) => {
      const envelope = parseSent(init?.body);

      if (available) sent.push(envelope);

      return available ? ack() : new Response('{"ok":false}', { status: 503 });
    });

    agent.start();
    // Queue several mutations while offline so ordering is observable.
    await agent.flush();
    scoreOnce(store);
    scoreOnce(store);
    scoreOnce(store);
    sent.length = 0;
    available = true;
    await waitForDue(outbox);
    expect(await agent.flush()).toBeGreaterThan(0);

    const sequence = sentEvents(sent).map((envelope) => envelope.seq);
    expect(sequence).toEqual([...sequence].sort((a, b) => a - b));
    expect(new Set(sequence).size).toBe(sequence.length);

    for (const envelope of sent) {
      if (envelope.kind === 'event') expect(envelope.prevSeq).toBe(envelope.seq - 1);

      if (envelope.kind === 'batch') {
        for (const event of envelope.events) {
          expect(event.prevSeq).toBe(event.seq - 1);
        }
      }

      expect(envelope.syncId).toBe(TOURNAMENT_ID);
      expect(envelope.schema).toBe(1);
    }

    agent.stop();
  });

  it('sends queued events as one batch request', async () => {
    let available = false;
    const sentBodies: PublicEnvelope[] = [];

    const { store, outbox, agent } = await setup('batch', async (_url, init) => {
      if (!available) return ack();
      sentBodies.push(parseSent(init?.body));

      return ack();
    });

    agent.start();
    await agent.flush();
    const sent: PublicEnvelope[] = [];
    available = true;
    scoreOnce(store);
    scoreOnce(store);
    scoreOnce(store);
    expect(outbox.count()).toBeGreaterThanOrEqual(3);
    await agent.flush();
    sent.push(...sentBodies);
    expect(outbox.count()).toBe(0);
    const batches = sent.filter((envelope) => envelope.kind === 'batch');
    expect(batches.length).toBe(1);
    expect(batches[0]?.kind === 'batch' ? batches[0].events.length : 0).toBeGreaterThanOrEqual(3);
    agent.stop();
  });

  it('waits one short beat so a burst of changes leaves as one request', async () => {
    const sent: PublicEnvelope[] = [];

    const { store, agent } = await setup(
      'coalesce',
      async (_url, init) => {
        sent.push(parseSent(init?.body));

        return ack();
      },
      [],
      { coalesceMs: 40 },
    );

    agent.start();
    await agent.flush();
    // Let the start-up snapshot's own timer drain before measuring.
    await new Promise((resolve) => setTimeout(resolve, 20));
    sent.length = 0;

    // A goal arrives with a clock start, a timeout and a card.
    scoreOnce(store);
    scoreOnce(store);
    expect(sent).toHaveLength(0);

    await new Promise((resolve) => setTimeout(resolve, 200));
    const batches = sent.filter((envelope) => envelope.kind === 'batch');
    expect(batches).toHaveLength(1);
    expect(batches[0]?.kind === 'batch' ? batches[0].events.length : 0).toBe(2);
    agent.stop();
  });

  it('recovers with a fresh snapshot after a sequence gap', async () => {
    let first = true;
    const sent: PublicEnvelope[] = [];

    const { outbox, agent } = await setup('recovery', async (_url, init) => {
      sent.push(parseSent(init?.body));

      if (first) {
        first = false;

        return new Response(JSON.stringify({ ok: false, code: 'GAP', needsSnapshot: true, currentSeq: 0 }), {
          status: 409,
        });
      }

      return ack();
    });

    agent.start();
    expect(await agent.flush()).toBe(0);
    expect(sent[0]?.kind).toBe('snapshot');
    await waitForDue(outbox);
    expect(await agent.flush()).toBeGreaterThan(0);
    expect(sent.some((envelope) => envelope.kind === 'snapshot' && envelope.seq > 1)).toBe(true);
    expect(outbox.count()).toBe(0);
    agent.stop();
  });

  it('aligns a lost local sequence to the worker after a stale snapshot', async () => {
    let first = true;
    const sent: PublicEnvelope[] = [];

    const { outbox, agent } = await setup('stale-align', async (_url, init) => {
      const envelope = parseSent(init?.body);

      if (first) {
        first = false;

        return new Response(
          JSON.stringify({ ok: false, code: 'STALE_SNAPSHOT', needsSnapshot: true, currentSeq: 5000 }),
          { status: 409 },
        );
      }

      sent.push(envelope);

      return ack();
    });

    agent.start();
    expect(await agent.flush()).toBe(0);
    await waitForDue(outbox);
    expect(await agent.flush()).toBeGreaterThan(0);
    expect(sent[0] && sent[0].kind !== 'batch' ? sent[0].seq : -1).toBe(5001);
    expect(outbox.count()).toBe(0);
    agent.stop();
  });

  it('never logs or exposes the ingestion credential on a 401', async () => {
    const logs: string[] = [];

    const { outbox, agent } = await setup(
      'unauthorized',
      async () => new Response('{"ok":false,"code":"UNAUTHORIZED"}', { status: 401 }),
      logs,
    );

    agent.start();
    expect(await agent.flush()).toBe(0);
    expect(outbox.count()).toBe(1);
    expect(logs.join('\n')).toContain('credentials were rejected');
    expect(logs.join('\n')).not.toContain(TOKEN);
    agent.stop();
  });

  it('produces envelopes the Cloudflare worker accepts', async () => {
    const sent: PublicEnvelope[] = [];

    const { agent } = await setup('wire-compat', async (_url, init) => {
      sent.push(parseSent(init?.body));

      return ack();
    });

    agent.start();
    expect(await agent.flush()).toBeGreaterThan(0);
    expect(sent.length).toBeGreaterThan(0);

    for (const envelope of sent) {
      expect(() => parseCloudflareEnvelope(envelope)).not.toThrow();
    }

    agent.stop();
  });

  it('scoring remains unchanged while the network is unavailable', async () => {
    const { store, agent } = await setup('scoring', async () => {
      throw new Error('offline');
    });

    agent.start();
    const before = store.state.updatedAt;
    const matchId = scoreOnce(store);
    expect(store.state.matches[matchId]?.scoreA).toBe(1);
    expect(store.state.updatedAt).toBeGreaterThanOrEqual(before);
    agent.stop();
  });
});
