/**
 * Public frontend tests.
 *
 * The browser cannot be rendered in this repository's node-only Vitest setup,
 * so the data client is tested directly with injected fetch and WebSocket
 * doubles, and routing/read-only guarantees are checked by reading the source.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PublicTournamentClient, type PublicSocket } from '../src/frontend/public/client';
import {
  applyPublicChanges,
  groupSchedule,
  matchesOnField,
  publicFieldChoices,
  publicPlaceRows,
  publicViewOptions,
  withQuery,
  stateFromPublic,
} from '../src/frontend/public/model';
import type { PublicChanges, PublicSnapshotState } from '../src/shared/publicSync';
import { isRealMatch, periodLeftSec } from '../src/shared/matchUtils';
import { phaseViews } from '../src/frontend/lib/radball';
import { resolveHostLocale } from '../src/frontend/lib/useI18n';

const ROOT = process.cwd();

const SYNC_ID = 'hall-1';

const BASE = 'https://public.example.com';

const SNAPSHOT: PublicSnapshotState = {
  tournament: {
    id: 't1',
    name: 'Public Cup',
    format: 'single-elimination',
    status: 'RUNNING',
    startedAt: 1,
    completedAt: null,
    championId: null,
  },
  fields: [{ id: '1', name: 'Field 1' }],
  participants: [
    { id: 'p1', name: 'Team A', team: null, seed: null, logo: null, fieldId: null },
    { id: 'p2', name: 'Team B', team: null, seed: null, logo: null, fieldId: null },
  ],
  matches: [
    {
      id: 'm1',
      tournamentId: 't1',
      round: 0,
      roundName: 'Final',
      position: 0,
      bracket: 'final',
      state: 'WAITING',
      participantAId: 'p1',
      participantBId: 'p2',
      scoreA: 0,
      scoreB: 0,
      winnerId: null,
      fieldId: '1',
      startedAt: null,
      finishedAt: null,
      halftimeScore: null,
      timer: {
        mode: 'down',
        running: false,
        anchorAt: null,
        elapsedMs: 0,
        periodStartElapsedMs: 0,
        period: 1,
        periodCount: 2,
        periodDurationSec: 300,
        breakEndsAt: null,
        breakRemainingMs: null,
        expired: false,
      },
      radball: null,
      custom: null,
      shootout: null,
    },
  ],
  standings: null,
  settings: {
    tournamentName: 'Public Cup',
    language: 'en',
    theme: 'dark',
    primaryColor: '#2f6fe4',
    accentColor: '#f1c21b',
    logoDataUrl: null,
    showSponsorBar: true,
    invertDisplayColors: false,
    displayScreen: 'scores',
    publicDisplayScreen: 'scores',
    clockStyle: 'classic',
    fieldNames: ['Field 1'],
    displayScreens: {},
    displayMessages: {},
  },
  events: [],
  publishedAt: 1000,
};

const SCORE_CHANGE: PublicChanges = {
  matches: {
    upserts: [{ ...SNAPSHOT.matches[0]!, scoreA: 3, state: 'RUNNING' }],
    removals: [],
  },
};

class FakeSocket implements PublicSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: string[] = [];

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  // The fake is driven by the test, not closed by the browser.
  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  message(raw: string): void {
    this.onmessage?.({ data: raw });
  }
}

interface Harness {
  client: PublicTournamentClient;
  sockets: FakeSocket[];
  counts: { state: number; events: number };
}

function harness(events: PublicChanges[] = []): Harness {
  const sockets: FakeSocket[] = [];
  const counts = { state: 0, events: 0 };

  const fetchImpl = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);

    if (url.includes('/api/state')) {
      counts.state += 1;

      return new Response(
        JSON.stringify({ ok: true, seq: 1000, snapshotSeq: 1000, stateSeq: 1000, snapshot: SNAPSHOT }),
        { status: 200 },
      );
    }

    if (url.includes('/api/events')) {
      counts.events += 1;
      const after = Number(new URL(url).searchParams.get('after') ?? 0);
      const seq = 1000 + events.length;
      const upToDate = seq <= after;
      const snapshot = upToDate ? null : events.reduce((state, changes) => applyPublicChanges(state, changes), SNAPSHOT);

      return new Response(
        JSON.stringify({ ok: true, seq, stateSeq: seq, snapshot, upToDate }),
        { status: 200 },
      );
    }

    return new Response('not found', { status: 404 });
  };

  // SAFETY: the stub implements the fetch signature exactly, minus the init
  // argument this client never passes to its GET requests.
  const client = new PublicTournamentClient({
    syncId: SYNC_ID,
    baseUrl: BASE,
    fetchImpl: fetchImpl as typeof fetch,
    socketFactory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);

      return socket;
    },
    retryBaseMs: 5,
    retryMaxMs: 20,
    // The tests open the socket themselves, so the fallback read that a silent
    // greeting waits for must not fire in the middle of a case.
    initialReadMs: 60_000,
  });

  return { client, sockets, counts };
}

async function tick(ms = 30): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function source(relative: string): string {
  return readFileSync(join(ROOT, relative), 'utf8');
}

describe('public routing', () => {
  it('exposes only spectator routes', () => {
    const app = source('src/frontend/public/App.tsx');

    expect(app).toContain("case 'field'");
    expect(app).toContain("case 'public'");

    for (const forbidden of [
      "case 'standings'",
      "case 'host'",
      "case 'setup'",
      "case 'settings'",
      "case 'teams'",
    ]) {
      expect(app, forbidden).not.toContain(forbidden);
    }
  });

  it('shows one menu of fields and no tournament picker', () => {
    const pages = source('src/frontend/public/pages.tsx');
    expect(pages).toContain('publicFieldChoices');
    const nav = pages.slice(pages.indexOf('<nav className="fieldnav"'), pages.indexOf('</nav>'));
    expect(nav).toContain('/field/');
    expect(nav).toContain('fieldnav__tournament');
    expect(pages).not.toContain('<select');
  });

  it('uses its own HTML entry and leaves the local app routes intact', () => {
    expect(source('src/frontend/public.html')).toContain('/public-main.tsx');
    const local = source('src/frontend/App.tsx');

    for (const route of ["case 'host'", "case 'field'", "case 'setup'", "case 'settings'"]) {
      expect(local, route).toContain(route);
    }
  });
});

describe('public language follows the host', () => {
  it('prefers a bridged language over the local client, and English when the host has none', () => {
    expect(resolveHostLocale('de', 'en')).toBe('de');
    expect(resolveHostLocale(undefined, 'de')).toBe('de');
    expect(resolveHostLocale(null, 'de')).toBe('en');
    expect(resolveHostLocale(undefined, undefined)).toBe('en');
  });

  it('bridges the public snapshot language into the shared i18n hook', () => {
    const app = readFileSync(join(ROOT, 'src/frontend/public/App.tsx'), 'utf8');
    expect(app).toContain('HostLocaleProvider');
    expect(app).toContain('usePublicSnapshot');
    const i18n = readFileSync(join(ROOT, 'src/frontend/lib/useI18n.ts'), 'utf8');
    expect(i18n).toContain('resolveHostLocale');
    expect(i18n).toContain('HostLocaleContext');
  });
});

describe('read-only public frontend', () => {
  it('contains no command, mutation or credential code', () => {
    const dir = join(ROOT, 'src/frontend/public');
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts') || name.endsWith('.tsx'));
    expect(files.length).toBeGreaterThan(0);

    for (const name of files) {
      const text = readFileSync(join(dir, name), 'utf8');
      expect(text, name).not.toContain('live.command');
      expect(text, name).not.toContain('live.connect');
      expect(text, name).not.toContain('INGEST_TOKEN');
      expect(text, name).not.toContain('PUBLIC_SYNC_TOKEN');
      expect(text, name).not.toMatch(/method:\s*['"]POST['"]/);
    }
  });
});

describe('public hydration', () => {
  it('takes the schedule from the field, not from the group that owns the game', () => {
    const state = stateFromPublic(SNAPSHOT);
    const other = state.matches['m1']!;

    const onField = {
      ...other,
      id: 'm2',
      fieldId: '2' as const,
      custom: { groupId: 'other-group', places: null, sideChange: false, sidesSwapped: false },
    };

    const matches = { m1: other, m2: onField };

    expect(matchesOnField(matches, '1').map((match) => match.id)).toEqual(['m1']);
    expect(matchesOnField(matches, '2').map((match) => match.id)).toEqual(['m2']);
    expect(matchesOnField(matches, null)).toEqual([]);
    expect(matchesOnField(matches, '3')).toEqual([]);
  });

  it('keeps a group schedule that has games still waiting in the queue', () => {
    const state = stateFromPublic(SNAPSHOT);
    const base = state.matches['m1']!;
    const group = { groupId: 'g1', places: null, sideChange: false, sidesSwapped: false };

    const inPlay = { ...base, custom: group, fieldId: '1' as const };
    const queued = { ...base, id: 'm2', custom: group, fieldId: null, state: 'READY' as const };
    const otherGroup = { ...base, id: 'm3', custom: { ...group, groupId: 'g2' }, fieldId: null };

    const withMatches = {
      ...state,
      matches: { m1: inPlay, m2: queued, m3: otherGroup },
      matchOrder: ['m1', 'm2', 'm3'],
    };

    // The queued game has no field yet; it is kept by its group, not dropped.
    expect(groupSchedule(withMatches, 'g1', '1').map((match) => match.id)).toEqual(['m1', 'm2']);
    expect(groupSchedule(withMatches, 'g2', '1').map((match) => match.id)).toEqual(['m1', 'm3']);
  });

  it('lists every running tournament and hydrates the one the visitor picked', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      views: [
        {
          key: 't1',
          name: 'Public Cup',
          format: 'single-elimination',
          status: 'RUNNING',
          fields: SNAPSHOT.fields,
          participants: SNAPSHOT.participants,
          matches: SNAPSHOT.matches,
          standings: null,
        },
        {
          key: 't2',
          name: 'Second Cup',
          format: 'custom-tournament',
          status: 'RUNNING',
          fields: [{ id: '2', name: 'Field 2' }],
          participants: [{ id: 'p3', name: 'Team C', team: null, seed: null, logo: null, fieldId: null }],
          matches: [],
          standings: null,
        },
      ],
    };

    expect(publicViewOptions(snapshot).map((option) => option.name)).toEqual(['Public Cup', 'Second Cup']);
    const picked = stateFromPublic(snapshot, 't2');

    expect(picked.tournament?.name).toBe('Second Cup');
    expect(Object.keys(picked.participants)).toEqual(['p3']);
    expect(picked.fields['2']?.name).toBe('Field 2');
    expect(stateFromPublic(snapshot, 't1').tournament?.name).toBe('Public Cup');
  });

  it('maps each field to the tournament playing on it', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      views: [
        {
          key: 't1',
          name: 'Public Cup',
          format: 'single-elimination',
          status: 'RUNNING',
          fields: SNAPSHOT.fields,
          participants: SNAPSHOT.participants,
          matches: SNAPSHOT.matches,
          standings: null,
        },
        {
          key: 't2',
          name: 'Second Cup',
          format: 'custom-tournament',
          status: 'RUNNING',
          fields: [
            { id: '1', name: 'Field 1' },
            { id: '2', name: 'Field 2' },
          ],
          participants: [
            { id: 'p3', name: 'Team C', team: null, seed: null, logo: null, fieldId: '2' },
          ],
          matches: [],
          standings: null,
        },
      ],
    };

    const choices = publicFieldChoices(snapshot);

    expect(choices.map((choice) => choice.fieldId)).toEqual(['1', '2']);
    expect(choices[0]?.tournamentName).toBe('Public Cup');
    expect(choices[1]?.tournamentName).toBe('Second Cup');
    expect(choices[0]?.match?.id).toBe('m1');
  });

  it('builds a compatible state and treats played fixtures as real matches', () => {
    const state = stateFromPublic(SNAPSHOT);
    expect(Object.keys(state.participants)).toHaveLength(2);
    expect(Object.keys(state.matches)).toHaveLength(1);
    expect(state.fields['1']?.name).toBe('Field 1');
    expect(state.settings.tournamentName).toBe('Public Cup');
    const played = stateFromPublic(applyPublicChanges(SNAPSHOT, SCORE_CHANGE));
    expect(played.matches['m1']?.scoreA).toBe(3);
    expect(isRealMatch(played.matches['m1']!)).toBe(true);
  });

  it('keeps the website display choice independent of the hall display', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      settings: { ...SNAPSHOT.settings, displayScreen: 'clock', publicDisplayScreen: 'results' },
    };

    const state = stateFromPublic(snapshot);
    expect(state.settings.displayScreen).toBe('clock');
    expect(state.settings.publicDisplayScreen).toBe('results');

    const switchable = stateFromPublic({
      ...SNAPSHOT,
      settings: { ...SNAPSHOT.settings, publicDisplayScreen: 'switch' },
    });

    expect(switchable.settings.publicDisplayScreen).toBe('switch');
  });

  it('keeps the second half base so the public clock does not read zero', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      matches: [
        {
          ...SNAPSHOT.matches[0]!,
          timer: {
            ...SNAPSHOT.matches[0]!.timer,
            period: 2,
            elapsedMs: 320_000,
            periodStartElapsedMs: 300_000,
          },
        },
      ],
    };

    const timer = stateFromPublic(snapshot).matches['m1']?.timer;
    expect(timer?.periodStartElapsedMs).toBe(300_000);
    expect(periodLeftSec(timer!, 0)).toBe(280);
  });

  it('keeps the mirror sync id on a public link', () => {
    const query = new URLSearchParams('syncId=radballtest');

    expect(withQuery('/field/1', query)).toBe('/field/1?syncId=radballtest');
    expect(withQuery('/', query)).toBe('/?syncId=radballtest');
    expect(withQuery('/field/1', new URLSearchParams(''))).toBe('/field/1');
  });

  it('prints no final places until a placement game has decided one', () => {
    const draft = stateFromPublic(SNAPSHOT);

    // No champion yet: a derived ranking is not a final place.
    expect(publicPlaceRows(draft, [])).toEqual([]);

    const decided = publicPlaceRows(draft, [
      { place: 1, teamId: 'p1', source: 'winner of Final #1', matchId: 'm1' },
      { place: 2, teamId: 'p2', source: 'loser of Final #1', matchId: 'm1' },
      { place: 3, teamId: null, source: 'NOT_DECIDED', matchId: null },
    ]);

    expect(decided.map((row) => row.place)).toEqual([1, 2, 3]);
    expect(decided[0]?.teamId).toBe('p1');
    expect(decided[2]?.source).toBeNull();
  });

  it('gives a custom tournament its named groups instead of an empty Radball competition', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      tournament: { ...SNAPSHOT.tournament!, format: 'custom-tournament' },
      standings: {
        tables: {
          't1:cgroup:0': [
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
        groups: [
          {
            id: 't1:cgroup:0',
            name: 'Group A',
            teamIds: ['p1', 'p2'],
            fieldId: '1',
            doubleRoundRobin: false,
            qualifies: 0,
          },
        ],
        groupOrder: ['t1:cgroup:0'],
        phases: [],
        phaseOrder: [],
      },
    };

    const state = stateFromPublic(snapshot);
    expect(state.radball).toBeNull();
    expect(state.custom?.groupOrder).toEqual(['t1:cgroup:0']);
    expect(state.custom?.groups['t1:cgroup:0']?.name).toBe('Group A');
    expect(state.custom?.tables['t1:cgroup:0']?.[0]?.points).toBe(3);
  });

  it('gives Radball tables a phase so the standings view can list their groups', () => {
    const snapshot: PublicSnapshotState = {
      ...SNAPSHOT,
      standings: {
        tables: {},
        rankings: {},
        places: [],
        groups: [
          {
            id: 'g1',
            name: 'Group A',
            teamIds: ['p1', 'p2'],
            fieldId: '1',
            doubleRoundRobin: false,
            qualifies: 1,
          },
        ],
        groupOrder: ['g1'],
        phases: [{ id: 'phase-1', name: 'Group stage', order: 0, groupIds: ['g1'] }],
        phaseOrder: ['phase-1'],
      },
    };

    const state = stateFromPublic(snapshot);
    expect(state.custom).toBeNull();
    expect(state.radball?.groups['g1']?.name).toBe('Group A');
    expect(state.radball?.phases['phase-1']?.groupIds).toEqual(['g1']);
    expect(phaseViews(state.radball!)).toHaveLength(1);
  });
});

describe('public WebSocket client', () => {
  it('resumes after a StrictMode-style stop/start', async () => {
    const h = harness();
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1000, stateSeq: 1000, state: SNAPSHOT }));
    await tick();
    expect(h.counts.state).toBe(0);
    expect(h.client.getSnapshot().state).not.toBeNull();

    h.client.stop();
    await h.client.start();
    h.sockets[1]!.open();
    h.sockets[1]!.message(JSON.stringify({ type: 'hello', seq: 1000, stateSeq: 1000, state: SNAPSHOT }));
    await tick();

    expect(h.counts.state).toBe(0);
    expect(h.client.getSnapshot().state).not.toBeNull();
    h.client.stop();
  });

  it('wraps the default fetch instead of storing it as a method', () => {
    const client = new PublicTournamentClient({
      syncId: SYNC_ID,
      baseUrl: BASE,
      socketFactory: (url) => new FakeSocket(url),
    });

    const stored = Object.getOwnPropertyDescriptor(client, 'fetchImpl')?.value;
    expect(stored).toBeDefined();
    expect(stored).not.toBe(globalThis.fetch);
    client.stop();
  });

  it('retries a transient network failure', async () => {
    let calls = 0;

    // SAFETY: the stub implements the fetch signature the client uses.
    const fetchImpl = (async () => {
      calls += 1;

      if (calls < 3) throw new Error('transient');

      return new Response(JSON.stringify({ ok: true, snapshot: SNAPSHOT }), { status: 200 });
    }) as typeof fetch;

    const client = new PublicTournamentClient({
      syncId: SYNC_ID,
      baseUrl: BASE,
      fetchImpl,
      socketFactory: (url) => new FakeSocket(url),
    });

    await client.refresh();
    expect(calls).toBe(3);
    expect(client.getSnapshot().state).not.toBeNull();
    client.stop();
  });

  it('reports an empty mirror instead of connecting forever', async () => {
    const client = new PublicTournamentClient({
      syncId: SYNC_ID,
      baseUrl: BASE,
      // SAFETY: the stub implements the fetch signature the client uses.
      fetchImpl: (async () => new Response(JSON.stringify({ ok: true, snapshot: null }), { status: 200 })) as typeof fetch,
      socketFactory: (url) => new FakeSocket(url),
      initialReadMs: 20,
    });

    await client.start();
    // The socket stays silent, so the fallback read answers instead.
    await tick(60);
    expect(client.getSnapshot().connection).toBe('error');
    expect(client.getSnapshot().error).toContain(SYNC_ID);
    client.stop();
  });

  it('applies changes carried in the socket frame with no extra request', async () => {
    const h = harness([SCORE_CHANGE]);
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1000, stateSeq: 1000, state: SNAPSHOT }));
    await tick();
    expect(h.counts.state).toBe(0);
    expect(h.client.getSnapshot().state?.matches['m1']?.scoreA).toBe(0);
    expect(h.sockets).toHaveLength(1);
    expect(h.sockets[0]?.url).toBe('wss://public.example.com/ws?syncId=hall-1');

    h.sockets[0]!.open();
    const afterOpen = h.counts.events;
    h.sockets[0]!.message(JSON.stringify({ type: 'event', seq: 1001, changes: SCORE_CHANGE }));
    await tick();

    // onopen may catch up once for anything missed during connect; the live
    // frame itself must not trigger another HTTP call.
    expect(h.counts.events).toBe(afterOpen);
    expect(h.client.getSnapshot().seq).toBe(1001);
    expect(h.client.getSnapshot().state?.matches['m1']?.scoreA).toBe(3);
    h.client.stop();
  });

  it('reads the whole state from the greeting, so a load costs no HTTP request', async () => {
    const h = harness();
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1050, stateSeq: 1050, state: SNAPSHOT }));
    await tick(60);

    expect(h.counts.state).toBe(0);
    expect(h.counts.events).toBe(0);
    expect(h.client.getSnapshot().state).not.toBeNull();
    expect(h.client.getSnapshot().seq).toBe(1050);
    h.client.stop();
  });

  it('reads the state once over HTTP from a greeting without a state', async () => {
    const h = harness();
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1000 }));
    await tick(60);

    expect(h.counts.state).toBe(1);
    expect(h.counts.events).toBe(0);
    expect(h.client.getSnapshot().state).not.toBeNull();
    h.client.stop();
  });

  it('catches up when the greeting is ahead of the state it holds', async () => {
    const h = harness([SCORE_CHANGE]);
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1000, stateSeq: 1000, state: SNAPSHOT }));
    await tick();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1001 }));
    await tick(500);

    expect(h.counts.events).toBe(1);
    expect(h.client.getSnapshot().state?.matches['m1']?.scoreA).toBe(3);
    h.client.stop();
  });

  it('does not buy a snapshot when a live tab comes back into view', async () => {
    const h = harness();
    await h.client.start();
    h.sockets[0]!.open();
    h.sockets[0]!.message(JSON.stringify({ type: 'hello', seq: 1000, stateSeq: 1000, state: SNAPSHOT }));
    await tick();
    const before = h.counts.state;

    h.client.revive();
    await tick(40);

    expect(h.counts.state).toBe(before);
    expect(h.sockets).toHaveLength(1);
    h.client.stop();
  });

  it('catches up in one call after a gap', async () => {
    const h = harness([SCORE_CHANGE]);
    await h.client.start();
    h.sockets[0]!.open();
    const before = h.counts.events;
    h.sockets[0]!.message(JSON.stringify({ type: 'event', seq: 1001 }));
    await tick(500);

    expect(h.counts.events - before).toBeLessThanOrEqual(1);
    expect(h.client.getSnapshot().state?.matches['m1']?.scoreA).toBe(3);
    h.client.stop();
  });

  it('reconnects automatically after a dropped socket', async () => {
    const h = harness();
    await h.client.start();
    h.sockets[0]!.open();
    const reconnectsBefore = h.client.getSnapshot().reconnects;
    h.sockets[0]!.drop();
    expect(h.client.getSnapshot().connection).toBe('reconnecting');
    await tick(60);
    expect(h.sockets).toHaveLength(2);
    expect(h.client.getSnapshot().reconnects).toBeGreaterThan(reconnectsBefore);
    h.client.stop();
  });

  it('uses one catch-up call after a sequence gap', async () => {
    const h = harness();
    await h.client.start();
    const before = h.counts.state;
    h.sockets[0]!.open();
    const eventsBefore = h.counts.events;
    h.sockets[0]!.message(JSON.stringify({ type: 'event', seq: 1100 }));
    await tick(500);
    expect(h.counts.events - eventsBefore).toBeLessThanOrEqual(1);
    expect(h.counts.state).toBe(before);
    h.client.stop();
  });
});
