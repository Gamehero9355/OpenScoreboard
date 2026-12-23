/** Host sounds are files in a folder next to the app, served only by name. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readSound } from '../src/backend/net/sounds';
import { createEmptyState } from '../src/backend/tournament/defaults';
import {
  claimHalfEndSound,
  createHalfEndDedupe,
  halfEndDueInMs,
  halfEndRunKey,
  halfEndSoundKey,
} from '../src/frontend/lib/halfEndSound';
import type { AppEvent, FieldId, Match, TournamentState } from '../src/shared/types';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();

    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsb-sounds-'));

  dirs.push(dir);

  return dir;
}

type HornEvent = Pick<AppEvent, 'type' | 'matchId' | 'text' | 'data'>;

/** A live tournament on Field 1, or the same match parked on Field 2. */
function hornState(period: number, parked: boolean) {
  const state = createEmptyState();

  // SAFETY: halfEndSoundKey only reads tournament.fieldIds and the field match map.
  state.tournament = { id: 'live', name: 'Live', fieldIds: ['1'] } as TournamentState['tournament'];
  // SAFETY: halfEndSoundKey only reads timer.period from the match.
  const match = { id: 'm1', timer: { period } } as Match;
  const fieldId: FieldId = parked ? '2' : '1';

  if (parked) {
    state.matches = {};
    state.fields['2'] = { ...state.fields['2']!, matchId: 'm1' };

    // SAFETY: stateForField only reads the run's tournament, matches and field pins.
    const parkedTournament = { id: 'parked', name: 'Parked', fieldIds: ['2'] } as NonNullable<
      TournamentState['tournament']
    >;

    state.fieldRuns = {
      '2': {
        runId: 'parked',
        fieldId: '2',
        name: 'Parked',
        tournament: parkedTournament,
        participants: {},
        participantOrder: [],
        matches: { m1: match },
        matchOrder: ['m1'],
        radball: null,
        custom: null,
        sourceSetup: null,
        fieldMatchIds: { '2': 'm1' },
        savedAt: 0,
      },
    };
  } else {
    state.matches = { m1: match };
    state.fields['1'] = { ...state.fields['1']!, matchId: 'm1' };
  }

  return { state, fieldId };
}

function timeUp(data?: Record<string, number>): HornEvent {
  const event: HornEvent = {
    type: 'TIMER_UPDATED',
    matchId: 'm1',
    text: { key: 'event.matchTimeUp' },
  };

  if (data) event.data = data;

  return event;
}

const halftime: HornEvent = {
  type: 'MATCH_HALFTIME',
  matchId: 'm1',
  text: { key: 'event.matchHalftime' },
};

describe('half-end horn keys', () => {
  it('uses one key for time-up and halftime on a live and a parked field', () => {
    for (const parked of [false, true]) {
      const { state, fieldId } = hornState(1, parked);

      expect(halfEndSoundKey(timeUp(), state, fieldId)).toBe('m1:half1:runnone');
      expect(halfEndSoundKey(halftime, state, fieldId)).toBe('m1:half1');
    }
  });

  it('gives the second-half time-up its own key', () => {
    const { state, fieldId } = hornState(2, true);

    expect(halfEndSoundKey(timeUp(), state, fieldId)).toBe('m1:half2:runnone');
  });

  it('prefers the period stored on the event', () => {
    const { state, fieldId } = hornState(2, false);

    expect(halfEndSoundKey(timeUp({ period: 1 }), state, fieldId)).toBe('m1:half1:runnone');
  });
});

describe('half-end horn dedupe', () => {
  it('claims a key once and ignores the same key again', () => {
    const dedupe = createHalfEndDedupe();

    expect(dedupe.claim('m1:half1')).toBe(true);
    expect(dedupe.claim('m1:half1')).toBe(false);
    expect(dedupe.has('m1:half1')).toBe(true);
  });

  it('rings again after the remembered half is cleared', () => {
    const dedupe = createHalfEndDedupe();

    expect(dedupe.claim('m1:half1')).toBe(true);
    dedupe.clear('m1', 1);
    expect(dedupe.claim('m1:half1')).toBe(true);
  });

  it('clears only the named match and half', () => {
    const dedupe = createHalfEndDedupe();

    dedupe.claim('m1:half1');
    dedupe.claim('m1:half2');
    dedupe.claim('m2:half1');
    dedupe.clear('m1', 1);
    expect(dedupe.has('m1:half1')).toBe(false);
    expect(dedupe.has('m1:half2')).toBe(true);
    expect(dedupe.has('m2:half1')).toBe(true);
  });

  it('gives a new clock run a new key, so a retyped time rings again', () => {
    const { state, fieldId } = hornState(1, false);
    const first = halfEndSoundKey(timeUp(), state, fieldId, { period: 1, anchorAt: 1000 });
    const second = halfEndSoundKey(timeUp(), state, fieldId, { period: 1, anchorAt: 9000 });

    expect(first).toBe(halfEndRunKey('m1', 1, 1000));
    expect(first).not.toBe(second);

    const dedupe = createHalfEndDedupe();

    expect(dedupe.claim(first!)).toBe(true);
    expect(dedupe.claim(second!)).toBe(true);
  });

  it('keeps the same key for a time-up and a halftime in the same run', () => {
    const { state, fieldId } = hornState(1, false);
    const timer = { period: 1, anchorAt: 1000 } as const;

    const timeUpKey = halfEndSoundKey(timeUp({ period: 1 }), state, fieldId, timer);
    const halftimeKey = halfEndSoundKey(halftime, state, fieldId, timer);

    const dedupe = createHalfEndDedupe();

    expect(halfEndRunKey('m1', 1, 1000)).toBe('m1:half1:run1000');
    expect(timeUpKey).toBe('m1:half1:run1000');
    expect(halftimeKey).toBe('m1:half1:run1000');
    expect(dedupe.claim(timeUpKey!)).toBe(true);
    expect(dedupe.claim(halftimeKey!)).toBe(false);
  });
});

describe('a half-end event after the clock stops', () => {
  it('takes the run anchor from the event when the timer has none', () => {
    const { state, fieldId } = hornState(1, false);

    state.matches.m1!.timer.anchorAt = null;

    expect(halfEndSoundKey(timeUp({ period: 1, anchorAt: 1000 }), state, fieldId)).toBe(
      halfEndRunKey('m1', 1, 1000),
    );
  });

  it('does not sound again when the local horn already rang for that run', () => {
    const { state, fieldId } = hornState(1, false);
    const played = createHalfEndDedupe();

    expect(claimHalfEndSound(timeUp({ period: 1, anchorAt: 1000 }), state, fieldId, played)).toBe(
      'm1:half1:run1000',
    );

    state.matches.m1!.timer.anchorAt = null;
    expect(claimHalfEndSound(timeUp({ period: 1, anchorAt: 1000 }), state, fieldId, played)).toBeNull();
    expect(claimHalfEndSound(timeUp({ period: 1 }), state, fieldId, played)).toBeNull();
  });

  it('skips a halftime event with no anchor when that half already rang', () => {
    const { state, fieldId } = hornState(1, false);
    const played = createHalfEndDedupe();

    played.claim(halfEndRunKey('m1', 1, 1000));

    expect(claimHalfEndSound(halftime, state, fieldId, played)).toBeNull();
    expect(claimHalfEndSound(halftime, state, fieldId, createHalfEndDedupe())).toBe('m1:half1');
  });
});

describe('the local half-end timing', () => {
  function running(overrides: Partial<Match['timer']> = {}) {
    // SAFETY: halfEndDueInMs only reads the timer fields set here.
    return {
      id: 'm1',
      timer: {
        mode: 'down',
        running: true,
        expired: false,
        anchorAt: 1000,
        elapsedMs: 0,
        periodStartElapsedMs: 0,
        periodDurationSec: 300,
        periodCount: 2,
        period: 1,
        durationSec: 600,
        breakEndsAt: null,
        breakRemainingMs: null,
        ...overrides,
      },
    } as Match;
  }

  it('waits until the running half reaches zero', () => {
    expect(halfEndDueInMs(running(), 1000)).toBe(300_000);
    expect(halfEndDueInMs(running(), 200_500)).toBe(100_500);
    expect(halfEndDueInMs(running(), 301_000)).toBe(0);
  });

  it('has nothing to wait for when paused, counting up or already expired', () => {
    expect(halfEndDueInMs(running({ running: false }), 1000)).toBeNull();
    expect(halfEndDueInMs(running({ mode: 'up' }), 1000)).toBeNull();
    expect(halfEndDueInMs(running({ expired: true }), 1000)).toBeNull();
    expect(halfEndDueInMs(null, 1000)).toBeNull();
  });
});

describe('host sounds', () => {
  it('reads a named mp3 as audio bytes', async () => {
    const dir = folder();

    writeFileSync(join(dir, 'horn.mp3'), Buffer.from([1, 2, 3]));

    const sound = await readSound(dir, 'horn.mp3');

    expect(sound?.contentType).toBe('audio/mpeg');
    expect([...(sound?.body ?? [])]).toEqual([1, 2, 3]);
  });

  it('refuses names that are not plain audio files in the folder', async () => {
    const dir = folder();

    writeFileSync(join(dir, 'horn.mp3'), Buffer.from([1]));

    expect(await readSound(dir, 'horn.wav')).toBeNull();
    expect(await readSound(dir, 'missing.mp3')).toBeNull();
    expect(await readSound(dir, '../horn.mp3')).toBeNull();
    expect(await readSound(null, 'horn.mp3')).toBeNull();
  });
});
