import { describe, expect, it } from 'vitest';
import {
  MAX_INGEST_BYTES,
  parseAfter,
  parseIngestEnvelope,
  parseLimit,
  parseSyncId,
  SchemaError,
} from '../src/protocol';
import { SNAPSHOT_STATE, snapshot, scoreEvent } from './fixtures';

describe('ingest envelope validation', () => {
  it('accepts a valid snapshot and a valid event unchanged', () => {
    const snap = snapshot('sync-a', 7);
    const parsed = parseIngestEnvelope(snap);
    expect(parsed.kind).toBe('snapshot');
    if (parsed.kind === 'snapshot') expect(parsed.state).toEqual(SNAPSHOT_STATE);

    const delta = scoreEvent('sync-a', 8, 2);
    expect(parseIngestEnvelope(delta)).toEqual(delta);
  });

  it('rejects unknown keys at the top level and inside nested objects', () => {
    expect(() => parseIngestEnvelope({ ...snapshot('sync-a', 1), extra: 1 })).toThrow(SchemaError);
    const badState = { ...SNAPSHOT_STATE, settings: { ...SNAPSHOT_STATE.settings, port: 3000 } };
    expect(() => parseIngestEnvelope({ ...snapshot('sync-a', 1), state: badState })).toThrow(/settings\.port/);
  });

  it('accepts the public website display choice, and an older agent without it', () => {
    const published = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        settings: { ...SNAPSHOT_STATE.settings, publicDisplayScreen: 'clock' as const },
      },
    };
    const parsed = parseIngestEnvelope(published);
    if (parsed.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(parsed.state.settings.publicDisplayScreen).toBe('clock');

    // A host still running the previous build does not publish this key. The
    // Worker must keep accepting its snapshots rather than stalling the mirror.
    const legacy = {
      ...SNAPSHOT_STATE,
      settings: { ...SNAPSHOT_STATE.settings },
    } as unknown as Record<string, unknown>;
    const legacySettings = legacy['settings'] as Record<string, unknown>;
    delete legacySettings['publicDisplayScreen'];
    const parsedLegacy = parseIngestEnvelope({ ...snapshot('sync-a', 1), state: legacy });
    if (parsedLegacy.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(parsedLegacy.state.settings.publicDisplayScreen).toBe('scores');

    const switchable = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        settings: { ...SNAPSHOT_STATE.settings, publicDisplayScreen: 'switch' as const },
      },
    };
    const parsedSwitchable = parseIngestEnvelope(switchable);
    if (parsedSwitchable.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(parsedSwitchable.state.settings.publicDisplayScreen).toBe('switch');

    // `switch` is public-only; the hall's own display keeps its smaller list.
    const hallSwitch = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        settings: { ...SNAPSHOT_STATE.settings, displayScreen: 'switch' },
      },
    };
    expect(() => parseIngestEnvelope(hallSwitch)).toThrow(/displayScreen/);

    const invalid = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        settings: { ...SNAPSHOT_STATE.settings, publicDisplayScreen: 'tv' },
      },
    };
    expect(() => parseIngestEnvelope(invalid)).toThrow(/publicDisplayScreen/);
  });

  it('accepts standings from an older agent that published no group metadata', () => {
    const legacy = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        standings: { tables: { g1: [] }, rankings: {}, places: [] },
      },
    };
    const parsed = parseIngestEnvelope(legacy);
    if (parsed.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(parsed.state.standings?.groups).toEqual([]);
    expect(parsed.state.standings?.groupOrder).toEqual([]);
    expect(parsed.state.standings?.phases).toEqual([]);
  });

  it('keeps the second-half base on the wire and tolerates an older agent', () => {
    const state = parseIngestEnvelope({
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        matches: [
          {
            ...SNAPSHOT_STATE.matches[0]!,
            timer: { ...SNAPSHOT_STATE.matches[0]!.timer, periodStartElapsedMs: 300_000 },
          },
        ],
      },
    });
    if (state.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(state.state.matches[0]?.timer.periodStartElapsedMs).toBe(300_000);

    const legacyTimer = { ...SNAPSHOT_STATE.matches[0]!.timer } as Record<string, unknown>;
    delete legacyTimer['periodStartElapsedMs'];
    const legacy = parseIngestEnvelope({
      ...snapshot('sync-a', 1),
      state: { ...SNAPSHOT_STATE, matches: [{ ...SNAPSHOT_STATE.matches[0]!, timer: legacyTimer }] },
    });
    if (legacy.kind !== 'snapshot') throw new Error('expected a snapshot');
    expect(legacy.state.matches[0]?.timer.periodStartElapsedMs).toBe(0);
  });

  it('rejects wrong schema, kind, sequence types and invalid ids', () => {
    const base = snapshot('sync-a', 1);
    expect(() => parseIngestEnvelope({ ...base, schema: 2 })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, kind: 'event' })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, seq: 1.5 })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, seq: -1 })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, syncId: 'Bad_ID' })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, eventId: 'bad id!' })).toThrow(SchemaError);
    expect(() => parseIngestEnvelope({ ...base, createdAt: 'now' })).toThrow(SchemaError);
  });

  it('requires a snapshot state and a non-empty change set', () => {
    const base = snapshot('sync-a', 1) as unknown as Record<string, unknown>;
    const withoutState = { ...base };
    delete withoutState.state;
    expect(() => parseIngestEnvelope(withoutState)).toThrow(SchemaError);

    const event = scoreEvent('sync-a', 2, 1) as unknown as Record<string, unknown>;
    expect(() => parseIngestEnvelope({ ...event, changes: {} })).toThrow(/at least one change/);
  });

  it('rejects malformed nested data and unsafe record keys', () => {
    const badTimer = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        matches: [{ ...SNAPSHOT_STATE.matches[0]!, timer: { ...SNAPSHOT_STATE.matches[0]!.timer, period: 3 } }],
      },
    };
    expect(() => parseIngestEnvelope(badTimer)).toThrow(/period/);

    const badKey = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        settings: {
          ...SNAPSHOT_STATE.settings,
          displayScreens: JSON.parse('{"__proto__":"scores"}') as Record<string, string>,
        },
      },
    };
    expect(() => parseIngestEnvelope(badKey)).toThrow(SchemaError);
  });

  it('accepts composite local ids containing colons', () => {
    const withCompositeId = {
      ...snapshot('sync-a', 1),
      state: {
        ...SNAPSHOT_STATE,
        matches: [{ ...SNAPSHOT_STATE.matches[0]!, id: 't_abc:w0:0' }],
        events: [
          {
            seq: 1,
            ts: 1,
            type: 'MATCH_STARTED',
            fieldId: null,
            matchId: 't_abc:w0:0',
            message: 'Started.',
          },
        ],
      },
    };
    expect(() => parseIngestEnvelope(withCompositeId)).not.toThrow();
  });

  it('keeps the body ceiling well within a Workers request limit', () => {
    expect(MAX_INGEST_BYTES).toBeLessThan(8 * 1024 * 1024);
  });
});

describe('query parameter validation', () => {
  it('validates sync ids', () => {
    expect(parseSyncId('sync-a')).toBe('sync-a');
    expect(() => parseSyncId('a')).toThrow(SchemaError);
    expect(() => parseSyncId(null)).toThrow(SchemaError);
  });

  it('validates cursors and limits', () => {
    expect(parseAfter(null)).toBe(0);
    expect(parseAfter('42')).toBe(42);
    expect(() => parseAfter('-1')).toThrow(SchemaError);
    expect(parseLimit(null)).toBe(200);
    expect(parseLimit('1000')).toBe(1000);
    expect(() => parseLimit('1001')).toThrow(SchemaError);
  });
});
