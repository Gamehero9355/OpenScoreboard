import { describe, expect, it } from 'vitest';
import { materialize } from '../src/materialize';
import { MATCH, SNAPSHOT_STATE } from './fixtures';

describe('materialize', () => {
  it('upserts and removes matches, participants and fields', () => {
    const result = materialize(SNAPSHOT_STATE, {
      matches: {
        upserts: [{ ...SNAPSHOT_STATE.matches[0]!, scoreA: 7 }],
        removals: [],
      },
      participants: { upserts: [], removals: ['p1'] },
      fields: { upserts: [{ id: '2', name: 'Field 2' }], removals: [] },
    });
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]?.scoreA).toBe(7);
    expect(result.participants).toHaveLength(0);
    expect(result.fields.map((field) => field.id)).toEqual(['1', '2']);
  });

  it('replaces single-slice values and appends events', () => {
    const result = materialize(SNAPSHOT_STATE, {
      tournament: null,
      standings: null,
      settings: { ...SNAPSHOT_STATE.settings, tournamentName: 'Renamed' },
      events: [{ seq: 2, ts: 2, type: 'SCORE_UPDATED', fieldId: null, matchId: null, message: 'Score.' }],
    });
    expect(result.tournament).toBeNull();
    expect(result.settings.tournamentName).toBe('Renamed');
    expect(result.events).toHaveLength(2);
  });

  it('replaces the tournament views with the ones in the change set', () => {
    const views = [
      {
        key: 't1',
        name: 'Renamed Cup',
        format: 'radball' as const,
        status: 'RUNNING' as const,
        fields: SNAPSHOT_STATE.fields,
        participants: SNAPSHOT_STATE.participants,
        matches: [{ ...MATCH, scoreA: 7 }],
        standings: null,
      },
    ];
    const result = materialize(SNAPSHOT_STATE, {
      views,
      matches: { upserts: [{ ...MATCH, scoreA: 7 }], removals: [] },
    });

    expect(result.views?.[0]?.name).toBe('Renamed Cup');
    expect(result.views?.[0]?.matches[0]?.scoreA).toBe(7);
    expect(SNAPSHOT_STATE.views).toBeUndefined();
  });

  it('does not mutate the input state', () => {
    const copy = JSON.parse(JSON.stringify(SNAPSHOT_STATE)) as typeof SNAPSHOT_STATE;
    materialize(SNAPSHOT_STATE, { matches: { upserts: [], removals: ['m1'] } });
    expect(SNAPSHOT_STATE).toEqual(copy);
  });
});
