/**
 * Per-field tournament runs (phase 1 of field assignment).
 *
 * The app still runs one tournament at a time. These tests pin the invariant
 * that makes switching safe: every competition slice travels with the run, and
 * parking the live event before loading another loses nothing.
 */
import { describe, expect, it } from 'vitest';
import { createTournament } from '../src/backend/tournament/engine';
import {
  activateFieldRun,
  clearFieldRun,
  parkFieldRun,
  parkLiveEverywhere,
  removeRunsNeedingFields,
} from '../src/backend/tournament/fieldRuns';
import { fieldQueue, homeFieldOf } from '../src/shared/matchUtils';
import { screenOnWallFor } from '../src/frontend/lib/displayConsole';
import type { Delta } from '../src/shared/types';
import { adminCtx, createQuickTournament, createTestStore, run } from './helpers';

function makeTournament(store: Awaited<ReturnType<typeof createTestStore>>['store'], name: string): string {
  run(store, adminCtx(store), (s, c, m) => {
    createTournament(
      s,
      {
        name,
        format: 'single-elimination',
        participants: [
          { name: `${name} A`, team: null, seed: null, checkedIn: true },
          { name: `${name} B`, team: null, seed: null, checkedIn: true },
        ],
        thirdPlaceMatch: false,
        seeded: true,
        seedValue: null,
        settings: null,
        generateBracketNow: true,
        fieldNames: ['Field 1', 'Field 2'],
      },
      c,
      m,
    );
  });

  return store.state.tournament?.id ?? '';
}

describe('per-field tournament runs', () => {
  it('records which fields a tournament is played on', async () => {
    const env = await createTestStore('field-runs-play-fields');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'One field cup',
          format: 'single-elimination',
          participants: [
            { name: 'A', team: null, seed: null, checkedIn: true },
            { name: 'B', team: null, seed: null, checkedIn: true },
          ],
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['1'],
          fieldNames: ['Field 1', 'Field 2'],
        },
        c,
        m,
      );
    });

    expect(env.store.state.tournament?.fieldIds).toEqual(['1']);
    await env.dispose();
  });

  it('keeps two groups apart when the setup is loaded onto different fields', async () => {
    const env = await createTestStore('field-runs-group-map');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Two groups',
          format: 'custom-tournament',
          participants: ['A1', 'A2', 'B1', 'B2'].map((name) => ({ name, team: null, seed: null, checkedIn: true })),
          thirdPlaceMatch: false,
          seeded: false,
          seedValue: null,
          settings: null,
          generateBracketNow: false,
          fieldNames: ['Field 1', 'Field 2', 'Field 3'],
          fieldsToPlay: ['2', '3'],
          custom: {
            groups: [
              { name: 'Group A', teamIndexes: [0, 1], fieldId: '1' },
              { name: 'Group B', teamIndexes: [2, 3], fieldId: '2' },
            ],
            groupGames: [
              { a: 0, b: 1 },
              { a: 2, b: 3 },
            ],
            rounds: [],
          },
        },
        c,
        m,
      );
    });

    const state = env.store.state;
    const groupIds = state.custom?.groupOrder ?? [];
    const pins = groupIds.map((id) => state.custom?.groups[id]?.fieldId);

    expect(pins).toEqual(['2', '3']);
    expect(state.tournament?.fieldIds).toEqual(['2', '3']);

    const groupGames = Object.values(state.matches).filter((match) => match.custom?.groupId);

    expect(groupGames.some((match) => homeFieldOf(state, match) === '2')).toBe(true);
    expect(groupGames.some((match) => homeFieldOf(state, match) === '3')).toBe(true);
    expect(state.fields['1']?.matchId ?? null).toBeNull();
    await env.dispose();
  });

  it('moves saved field pins onto the fields the host chose', async () => {
    const env = await createTestStore('field-runs-pins');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Pinned cup',
          format: 'manual-schedule',
          participants: [
            { name: 'A', team: null, seed: null, checkedIn: true },
            { name: 'B', team: null, seed: null, checkedIn: true },
          ],
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['3'],
          fieldNames: ['Field 1', 'Field 2', 'Field 3'],
          manualMatches: [
            { a: 0, b: 1, fieldId: '1' },
            { a: 0, b: 1, fieldId: '2' },
          ],
        },
        c,
        m,
      );
    });

    // The first fixture in the host's order is the one on the field. The rest
    // wait unpinned instead of all being forced onto the same field.
    const first = env.store.state.matchOrder[0] ?? '';

    expect(env.store.state.matches[first]?.fieldId).toBe('3');
    expect(env.store.state.fields['3']?.matchId).toBe(first);
    expect(Object.values(env.store.state.matches).filter((match) => match.fieldId !== null)).toHaveLength(1);
    expect(env.store.state.fields['1']?.matchId ?? null).toBeNull();
    expect(env.store.state.fields['2']?.matchId ?? null).toBeNull();
    // Every fixture belongs to the chosen field, so all of them show up in its
    // queue -- not just the one match currently sitting on the field.
    expect(fieldQueue(env.store.state, '3').map((match) => match.id).sort()).toEqual(
      Object.keys(env.store.state.matches).sort(),
    );
    await env.dispose();
  });

  it('loads a manual schedule from its first fixture, not from a saved pin', async () => {
    const env = await createTestStore('field-runs-manual-order');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Pinned schedule',
          format: 'manual-schedule',
          participants: ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => ({
            name, team: null, seed: null, checkedIn: true,
          })),
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['1'],
          fieldNames: ['Field 1', 'Field 2', 'Field 3'],
          manualMatches: [
            { a: 0, b: 1, fieldId: '2' },
            { a: 2, b: 3, fieldId: '3' },
            { a: 4, b: 5, fieldId: '1' },
            { a: 0, b: 2 },
          ],
        },
        c,
        m,
      );
    });

    const state = env.store.state;
    const first = state.matchOrder[0] ?? '';
    const third = state.matchOrder[2] ?? '';

    expect(state.fields['1']?.matchId).toBe(first);
    expect(state.matches[first]?.state).toBe('ASSIGNED');
    expect(state.matches[third]?.fieldId).toBeNull();
    expect(state.matches[third]?.state).toBe('READY');
    expect(Object.values(state.matches).filter((match) => match.fieldId !== null)).toHaveLength(1);
    await env.dispose();
  });

  it('does not list a match from another field queue just because its roster guesses that field', async () => {
    const env = await createTestStore('field-runs-queue-owner');
    createQuickTournament(env.store, { participants: 4 });
    const matchId = env.store.state.matchOrder[0] ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      for (const participant of Object.values(s.participants)) participant.fieldId = '1';
      const match = s.matches[matchId];

      if (match) {
        match.fieldId = '2';
        s.fields['2'] = { ...s.fields['2']!, matchId };
      }

      m.matches.add(matchId);
      m.fields.add('2');
    });

    expect(fieldQueue(env.store.state, '2').map((match) => match.id)).toContain(matchId);
    expect(fieldQueue(env.store.state, '1').map((match) => match.id)).not.toContain(matchId);
    await env.dispose();
  });

  it('parks a whole tournament on a field and recalls it later', async () => {
    const env = await createTestStore('field-runs');
    createQuickTournament(env.store, { participants: 4 });
    const firstId = env.store.state.tournament?.id ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    expect(env.store.state.fieldRuns['1']?.tournament.id).toBe(firstId);
    expect(env.store.state.activeFieldId).toBe('1');

    const secondId = makeTournament(env.store, 'Second');
    expect(secondId).not.toBe(firstId);
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '2', m, 2_000);
    });

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '1', m, 3_000);
    });
    expect(env.store.state.tournament?.id).toBe(firstId);
    expect(env.store.state.matches).toEqual(env.store.state.fieldRuns['1']?.matches);

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '2', m, 4_000);
    });
    expect(env.store.state.tournament?.id).toBe(secondId);
    // Switching parks the live event back under its previous field.
    expect(env.store.state.fieldRuns['1']?.tournament.id).toBe(firstId);

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '1', m, 5_000);
    });
    expect(env.store.state.tournament?.id).toBe(firstId);
    await env.dispose();
  });

  it('reads the wall screen from the field run the field is playing', async () => {
    const env = await createTestStore('field-runs-wall-screen');

    // A first event plays on Field 1 and is parked there; a second event then
    // takes only Field 2. Field 1's match now lives in its parked run, outside
    // the live match slices, exactly like a field running in the background.
    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Parked cup',
          format: 'single-elimination',
          participants: ['A', 'B', 'C', 'D'].map((name) => ({ name, team: null, seed: null, checkedIn: true })),
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['1'],
          fieldNames: ['Field 1', 'Field 2'],
        },
        c,
        m,
      );
    });

    const firstMatchId = env.store.state.fields['1']?.matchId ?? '';

    expect(firstMatchId).not.toBe('');

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      const match = s.fieldRuns?.['1']?.matches[firstMatchId];

      if (match) match.state = 'HALFTIME';
      m.fieldRuns = true;
    });
    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Live cup',
          format: 'single-elimination',
          participants: ['E', 'F'].map((name) => ({ name, team: null, seed: null, checkedIn: true })),
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['2'],
          fieldNames: ['Field 1', 'Field 2'],
        },
        c,
        m,
      );
    });

    expect(env.store.state.tournament?.name).toBe('Live cup');
    expect(env.store.state.matches[firstMatchId]).toBeUndefined();
    expect(screenOnWallFor(env.store.state, '1', 'scores')).toBe('pause');
    expect(screenOnWallFor(env.store.state, '1', 'clock')).toBe('clock');
    await env.dispose();
  });

  it('advances a background field without changing the focused tournament', async () => {
    const env = await createTestStore('field-runs-background');
    createQuickTournament(env.store, { participants: 4 });
    const firstId = env.store.state.tournament?.id ?? '';
    const firstMatchId = env.store.state.matchOrder[0] ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    const secondId = makeTournament(env.store, 'Second');
    const secondMatchId = env.store.state.matchOrder[0] ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '2', m, 2_000);
    });
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '1', m, 3_000);
    });

    // Score a match that belongs to the other field.
    env.store.applyForField(
      '2',
      (s, _c, m) => {
        const match = s.matches[secondMatchId];

        if (match) {
          match.scoreA = 7;
          m.matches.add(match.id);
          m.urgency = 'immediate';
        }
      },
      adminCtx(env.store),
    );

    expect(env.store.state.tournament?.id).toBe(firstId);
    expect(env.store.state.activeFieldId).toBe('1');
    expect(env.store.state.matches[firstMatchId]?.scoreA).toBe(0);
    expect(env.store.state.fieldRuns['2']?.matches[secondMatchId]?.scoreA).toBe(7);

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '2', m, 4_000);
    });
    expect(env.store.state.tournament?.id).toBe(secondId);
    expect(env.store.state.matches[secondMatchId]?.scoreA).toBe(7);
    await env.dispose();
  });

  it('sends a match delta when a background field of the same run is changed', async () => {
    const env = await createTestStore('field-runs-shared-delta');
    createQuickTournament(env.store, { participants: 4 });
    const matchId = env.store.state.matchOrder[0] ?? '';

    run(env.store, adminCtx(env.store), (s, c, m) => {
      // One tournament parked under both fields, as a custom tournament on two
      // fields is. The host still has Field 1 in focus.
      const parked = parkLiveEverywhere(s, '1', c.now);

      s.fieldRuns = { '1': parked, '2': structuredClone(parked) };
      m.fieldRuns = true;
    });

    const deltas: Delta[] = [];
    const unsubscribe = env.store.subscribe((delta) => deltas.push(delta));

    env.store.applyForField(
      '2',
      (s, _c, m) => {
        const match = s.matches[matchId];

        if (match) {
          match.scoreA = 5;
          m.matches.add(match.id);
          m.urgency = 'immediate';
        }
      },
      adminCtx(env.store),
    );
    unsubscribe();

    expect(env.store.state.activeFieldId).toBe('1');
    expect(deltas).toHaveLength(1);
    expect(deltas[0].fieldRuns).toBeDefined();
    expect(deltas[0].matches?.map((match) => match.id)).toContain(matchId);
    expect(deltas[0].matches?.find((match) => match.id === matchId)?.scoreA).toBe(5);
    await env.dispose();
  });

  it('sends the shelf when a background field files a finished tournament', async () => {
    const env = await createTestStore('field-runs-shelf-delta');
    createQuickTournament(env.store, { participants: 4 });

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    makeTournament(env.store, 'Second');
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '2', m, 2_000);
    });
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '1', m, 3_000);
    });

    const deltas: Delta[] = [];
    const unsubscribe = env.store.subscribe((delta) => deltas.push(delta));

    env.store.applyForField(
      '2',
      (_s, _c, m) => {
        m.savedTournaments = true;
      },
      adminCtx(env.store),
    );
    unsubscribe();

    expect(deltas).toHaveLength(1);
    expect(deltas[0].savedTournaments).toBeDefined();
    await env.dispose();
  });

  it('expires a background field clock without disturbing the focused one', async () => {
    const env = await createTestStore('field-runs-timers');
    createQuickTournament(env.store, { participants: 4 });
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    makeTournament(env.store, 'Second');
    const backgroundMatchId = env.store.state.matchOrder[0] ?? '';
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '2', m, 2_000);
    });
    run(env.store, adminCtx(env.store), (s, _c, m) => {
      activateFieldRun(s, '1', m, 3_000);
    });

    env.store.applyForField(
      '2',
      (s, _c, m) => {
        const match = s.matches[backgroundMatchId];

        if (match) {
          match.state = 'RUNNING';
          match.timer.running = true;
          match.timer.anchorAt = Date.now() - 400_000;
          match.timer.elapsedMs = 0;
          match.timer.periodStartElapsedMs = 0;
          m.matches.add(match.id);
        }
      },
      adminCtx(env.store),
    );

    env.store.advanceTimers(Date.now() + 1_000);
    expect(env.store.state.fieldRuns['2']?.matches[backgroundMatchId]?.state).toBe('PAUSED');
    expect(env.store.state.activeFieldId).toBe('1');
    await env.dispose();
  });

  it('survives a state round-trip through restore', async () => {
    const env = await createTestStore('field-runs-restore');
    createQuickTournament(env.store, { participants: 4 });
    const liveId = env.store.state.tournament?.id ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
    });
    const restored: typeof env.store.state = JSON.parse(JSON.stringify(env.store.state));

    await env.store.restore(restored);
    expect(env.store.state.fieldRuns['1']?.tournament.id).toBe(liveId);
    expect(env.store.state.activeFieldId).toBe('1');
    await env.dispose();
  });

  it('drops parked copies of a run that needed a field taken by another event', async () => {
    const env = await createTestStore('field-runs-dependent');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Cup on 1 and 2',
          format: 'single-elimination',
          participants: [
            { name: 'A', team: null, seed: null, checkedIn: true },
            { name: 'B', team: null, seed: null, checkedIn: true },
          ],
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['1', '2'],
        },
        c,
        m,
      );

      const cup = parkLiveEverywhere(s, '1', c.now);
      s.fieldRuns = { '1': cup, '2': structuredClone(cup) };

      // An event on another field that does not need the taken field survives.
      const other = structuredClone(cup);
      other.runId = 'other-run';
      other.tournament = { ...other.tournament, id: 'other-run', fieldIds: ['2'] };
      s.fieldRuns['3'] = other;

      removeRunsNeedingFields(s, ['1'], m);
    });

    expect(env.store.state.fieldRuns['2']).toBeUndefined();
    expect(env.store.state.fieldRuns['3']?.runId).toBe('other-run');
    await env.dispose();
  });

  it('clears a stale parked run when an old snapshot is restored', async () => {
    const env = await createTestStore('field-runs-restore-stale');

    run(env.store, adminCtx(env.store), (s, c, m) => {
      createTournament(
        s,
        {
          name: 'Cup on 1 and 2',
          format: 'single-elimination',
          participants: [
            { name: 'A', team: null, seed: null, checkedIn: true },
            { name: 'B', team: null, seed: null, checkedIn: true },
          ],
          thirdPlaceMatch: false,
          seeded: true,
          seedValue: null,
          settings: null,
          generateBracketNow: true,
          fieldsToPlay: ['1', '2'],
        },
        c,
        m,
      );

      const cup = parkLiveEverywhere(s, '1', c.now);
      s.fieldRuns = { '1': cup, '2': structuredClone(cup) };

      // A snapshot written before the cleanup: field 1 has a different event
      // while field 2 still holds the cup that needed it.
      const newer = structuredClone(cup);
      newer.runId = 'newer-run';
      newer.tournament = { ...newer.tournament, id: 'newer-run', fieldIds: ['1'] };
      s.fieldRuns['1'] = newer;
    });

    const snapshot: typeof env.store.state = JSON.parse(JSON.stringify(env.store.state));
    await env.store.restore(snapshot);

    expect(env.store.state.fieldRuns['1']?.runId).toBe('newer-run');
    expect(env.store.state.fieldRuns['2']).toBeUndefined();
    await env.dispose();
  });

  it('clears a parked run without touching the live tournament', async () => {
    const env = await createTestStore('field-runs-clear');
    createQuickTournament(env.store, { participants: 4 });
    const liveId = env.store.state.tournament?.id ?? '';

    run(env.store, adminCtx(env.store), (s, _c, m) => {
      parkFieldRun(s, '1', m, 1_000);
      clearFieldRun(s, '1', m);
    });

    expect(env.store.state.fieldRuns['1']).toBeUndefined();
    expect(env.store.state.tournament?.id).toBe(liveId);
    await env.dispose();
  });

  it('refuses to activate a field with no parked tournament', async () => {
    const env = await createTestStore('field-runs-empty');

    expect(() =>
      run(env.store, adminCtx(env.store), (s, _c, m) => {
        activateFieldRun(s, '1', m, 1_000);
      }),
    ).toThrow();
    await env.dispose();
  });
});
