import { env } from 'cloudflare:workers';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { MATCH, scoreEvent, snapshot, SNAPSHOT_STATE, TEST_TOKEN } from './fixtures';

const testEnv = { ...env, INGEST_TOKEN: TEST_TOKEN } as Env;
let sequence = 0;

function syncId(name: string): string {
  sequence += 1;
  return `${name}-${sequence}`;
}

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await worker.fetch(request as Parameters<typeof worker.fetch>[0], testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

function ingest(body: unknown, token = TEST_TOKEN): Request {
  return new Request('http://example.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function body(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe('public read endpoints', () => {
  it('answers health without credentials', async () => {
    const response = await call(new Request('http://example.test/api/health'));
    expect(response.status).toBe(200);
    expect((await body(response)).ok).toBe(true);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('answers the crest list without a 404 and lets the browser keep it', async () => {
    const response = await call(new Request('http://example.test/api/logos'));
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ files: [], defaultFile: null, dir: '', exists: false });
    expect(response.headers.get('Cache-Control')).toContain('max-age=3600');
  });

  it('requires syncId and validates cursors', async () => {
    expect((await call(new Request('http://example.test/api/state'))).status).toBe(400);
    expect((await call(new Request('http://example.test/api/state?syncId=A'))).status).toBe(400);
    expect((await call(new Request('http://example.test/api/events?syncId=ok&limit=1001'))).status).toBe(400);
    expect((await call(new Request('http://example.test/api/events?syncId=ok&after=-1'))).status).toBe(400);
  });

  it('refuses methods that are not read-only', async () => {
    const response = await call(new Request('http://example.test/api/state?syncId=ok', { method: 'POST' }));
    expect(response.status).toBe(404);
    const ws = await call(new Request('http://example.test/ws?syncId=ok', { method: 'POST' }));
    expect(ws.status).toBe(405);
    const upgrade = await call(new Request('http://example.test/ws?syncId=ok'));
    expect(upgrade.status).toBe(426);
  });

  it('never leaks the ingest token to a public client', async () => {
    const id = syncId('public');
    expect((await call(ingest(snapshot(id, 1)))).status).toBe(200);
    for (const path of [`/api/state?syncId=${id}`, `/api/events?syncId=${id}`, '/api/health']) {
      const response = await call(new Request(`http://example.test${path}`));
      const text = await response.text();
      expect(text).not.toContain(TEST_TOKEN);
      expect(text).not.toContain('Authorization');
    }
  });
});

describe('authenticated ingestion', () => {
  it('rejects missing, wrong and malformed credentials', async () => {
    const id = syncId('auth');
    expect((await call(ingest(snapshot(id, 1), ''))).status).toBe(401);
    expect((await call(ingest(snapshot(id, 1), 'wrong-token'))).status).toBe(401);
    const noHeader = new Request('http://example.test/api/ingest', {
      method: 'POST', body: JSON.stringify(snapshot(id, 1)),
    });
    expect((await call(noHeader)).status).toBe(401);
  });

  it('rejects malformed JSON and schema violations', async () => {
    const badJson = new Request('http://example.test/api/ingest', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: '{not json',
    });
    const badJsonResponse = await call(badJson);
    expect(badJsonResponse.status).toBe(400);
    expect((await body(badJsonResponse)).code).toBe('MALFORMED_JSON');

    const bad = { ...snapshot(syncId('bad'), 1), unexpected: true };
    const badResponse = await call(ingest(bad));
    expect(badResponse.status).toBe(400);
    expect((await body(badResponse)).code).toBe('INVALID_SCHEMA');
  });

  it('requires a snapshot before any event', async () => {
    const id = syncId('needs-snap');
    const response = await call(ingest(scoreEvent(id, 1, 1)));
    expect(response.status).toBe(409);
    const result = await body(response);
    expect(result.code).toBe('SNAPSHOT_REQUIRED');
    expect(result.needsSnapshot).toBe(true);
  });

  it('ingests a snapshot and exposes it through the read API', async () => {
    const id = syncId('snapshot');
    const response = await call(ingest(snapshot(id, 10)));
    expect(response.status).toBe(200);
    expect((await body(response)).duplicate).toBe(false);

    const stateResponse = await call(new Request(`http://example.test/api/state?syncId=${id}`));
    const state = await body(stateResponse);
    expect(state.ok).toBe(true);
    expect(state.seq).toBe(10);
    expect(state.snapshotSeq).toBe(10);
    expect(state.snapshot).toEqual(SNAPSHOT_STATE);

    const events = await body(await call(new Request(`http://example.test/api/events?syncId=${id}&after=9`)));
    expect(events.snapshot).toEqual(SNAPSHOT_STATE);
    expect(events.stateSeq).toBe(10);
  });

  it('applies a monotonic event and deduplicates its event id', async () => {
    const id = syncId('dedupe');
    await call(ingest(snapshot(id, 10)));

    const first = await call(ingest(scoreEvent(id, 11, 3)));
    expect(first.status).toBe(200);
    expect((await body(first)).lastSeq).toBe(11);

    const replay = await call(ingest(scoreEvent(id, 11, 3)));
    expect(replay.status).toBe(200);
    const replayBody = await body(replay);
    expect(replayBody.duplicate).toBe(true);
    expect(replayBody.seq).toBe(11);

    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${id}`)));
    expect(state.seq).toBe(11);
    expect(state.stateSeq).toBe(11);
    const currentState = state.snapshot as { matches: Array<{ scoreA: number }> };
    expect(currentState.matches[0]?.scoreA).toBe(3);
    const catchup = await body(await call(new Request(`http://example.test/api/events?syncId=${id}&after=9`)));
    expect((catchup.snapshot as { matches: Array<{ scoreA: number }> }).matches[0]?.scoreA).toBe(3);
    expect(catchup.upToDate).toBe(false);
  });

  it('applies a batch of events in one ingest', async () => {
    const id = syncId('batch');
    await call(ingest(snapshot(id, 10)));
    const batch = {
      schema: 1,
      kind: 'batch',
      syncId: id,
      events: [scoreEvent(id, 11, 1), scoreEvent(id, 12, 2, 'evt-12-batch')],
    };
    const response = await call(ingest(batch));
    expect(response.status).toBe(200);
    const result = await body(response);
    expect(result.lastSeq).toBe(12);
    expect(result.count).toBe(2);
    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${id}`)));
    expect((state.snapshot as { matches: Array<{ scoreA: number }> }).matches[0]?.scoreA).toBe(2);
  });

  it('rejects gaps, stale sequences and prevSeq mismatches with recovery hints', async () => {
    const id = syncId('ordering');
    await call(ingest(snapshot(id, 10)));
    await call(ingest(scoreEvent(id, 11, 1)));

    const gap = await body(await call(ingest(scoreEvent(id, 13, 2, 'evt-13'))));
    expect(gap.code).toBe('GAP');
    expect(gap.currentSeq).toBe(11);
    expect(gap.needsSnapshot).toBe(true);

    const stale = await body(await call(ingest(scoreEvent(id, 11, 2, 'evt-stale'))));
    expect(stale.code).toBe('STALE_SEQUENCE');

    const mismatch = await body(await call(ingest({ ...scoreEvent(id, 12, 2, 'evt-mismatch'), prevSeq: 0 })));
    expect(mismatch.code).toBe('PREV_MISMATCH');

    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${id}`)));
    expect(state.seq).toBe(11);
  });

  it('rejects stale snapshots but accepts a same-sequence repair', async () => {
    const id = syncId('stale');
    await call(ingest(snapshot(id, 10)));
    await call(ingest(scoreEvent(id, 11, 1)));

    const stale = await body(await call(ingest(snapshot(id, 9, 'snap-stale'))));
    expect(stale.code).toBe('STALE_SNAPSHOT');
    expect(stale.currentSeq).toBe(11);

    const repair = await call(ingest(snapshot(id, 11, 'snap-repair')));
    expect(repair.status).toBe(200);
    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${id}`)));
    expect(state.seq).toBe(11);
    expect(state.snapshotSeq).toBe(11);

    // The repair event id is now deduplicated as well.
    const duplicate = await body(await call(ingest(snapshot(id, 11, 'snap-repair'))));
    expect(duplicate.duplicate).toBe(true);
  });

  it('applies view changes delivered as incremental events', async () => {
    const id = syncId('views');
    const view = {
      key: 't1',
      name: 'Test Cup',
      format: 'radball' as const,
      status: 'RUNNING' as const,
      fields: SNAPSHOT_STATE.fields,
      participants: SNAPSHOT_STATE.participants,
      matches: SNAPSHOT_STATE.matches,
      standings: null,
    };
    const first = { ...snapshot(id, 1), state: { ...SNAPSHOT_STATE, views: [view] } };
    expect((await call(ingest(first))).status).toBe(200);

    const event = scoreEvent(id, 2, 7);
    const changed = { ...event, changes: { ...event.changes, views: [{ ...view, matches: [{ ...MATCH, scoreA: 7 }] }] } };
    expect((await call(ingest(changed))).status).toBe(200);

    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${id}`)));
    const snapshotViews = (state.snapshot as { views?: { matches: { scoreA: number }[] }[] }).views;
    expect(snapshotViews?.[0]?.matches[0]?.scoreA).toBe(7);
  });

  it('isolates mirrors by sync id', async () => {
    const a = syncId('tenant-a');
    const b = syncId('tenant-b');
    await call(ingest(snapshot(a, 5)));
    const state = await body(await call(new Request(`http://example.test/api/state?syncId=${b}`)));
    expect(state.seq).toBe(0);
    expect(state.snapshot).toBeNull();
  });
});

describe('public site routing', () => {
  it('sends the stale /public URL to the canonical root, keeping syncId', async () => {
    const response = await call(new Request('http://example.test/public?syncId=hall-1'));
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/?syncId=hall-1');
  });

  it('serves the public entry directly without an .html redirect loop', async () => {
    for (const path of ['/', '/bracket', '/index.html']) {
      const response = await call(new Request(`http://example.test${path}`));
      expect(response.status, path).toBe(200);
      expect(await response.text()).toContain('id="root"');
    }
  });
});
