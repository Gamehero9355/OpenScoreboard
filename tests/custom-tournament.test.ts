/**
 * The custom tournament: groups -> group games -> published rankings ->
 * authored rounds -> final places.
 *
 * Acceptance cases:
 *   1. Creating stores the authored structure: group games locked in round 1,
 *      round games unlocked in their authored rounds, references intact.
 *   2. Group results produce tables, and a completed group publishes its
 *      ranking, which fills a round game waiting on "1st from Group A".
 *   3. A round game fed by "winner of <game>" fills from that game's result,
 *      and the placement games hand out the final places -- with place 1
 *      crowning the champion. Correcting a game a downstream match already
 *      used is refused (DOWNSTREAM_STARTED).
 *   4. Group games may draw (allowDraws); round and placement games never do.
 *   5. Removing a not-yet-started game works and cleans the feeder wiring;
 *      removing a finished one is refused.
 *   6. A reset keeps the structure but withdraws rankings and places.
 *   7. The structure survives a store close and re-open (snapshot round trip).
 *   8. The engine refuses a malformed structure (cross-group game).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { TournamentState } from '../src/shared/types';
import { computeResults } from '../src/shared/stats';
import { adminCtx, createTestStore, playMatch, run, type TestStore } from './helpers';
import { createTournament, resetTournament, setGroupOrder, type CreateTournamentInput } from '../src/backend/tournament/engine';
import {
  assignMatchToField,
  endHalf,
  finishMatch,
  startMatch,
  startSecondHalf,
  swapSides,
} from '../src/backend/tournament/matchops';
import { correctScore, updateScore } from '../src/backend/tournament/scoring';
import { recordCustomPlacementOvertime, removeCustomGame, resolveCustomTieBreak } from '../src/backend/tournament/customRounds';
import {
  customOvertimeLevel,
  customOvertimeSeconds,
  isCustomPlacementGame,
  pendingCustomPlaceTies,
  pendingCustomTies,
} from '../src/shared/customTies';
import { EngineError } from '../src/backend/util/errors';
import { TournamentStore } from '../src/backend/store/store';
import { fieldQueue, groupLabelOfMatch, homeFieldOf } from '../src/shared/matchUtils';
import { COMMANDS } from '../src/shared/commands';
import { buildEffectiveSetup, createDraft } from '../src/frontend/pages/SetupPage';

const stores: TestStore[] = [];

afterEach(async () => {
  const open = [...stores];

  stores.length = 0;

  for (const store of open) await store.dispose();
});

async function makeStore(): Promise<TestStore> {
  const store = await createTestStore('custom');

  stores.push(store);

  return store;
}

/** A 2x3 custom tournament: two groups of three, semifinals, final and places 3/4. */
function customInput(names: string[], overrides: Partial<CreateTournamentInput> = {}): CreateTournamentInput {
  return {
    name: 'Custom Cup',
    format: 'custom-tournament',
    participants: names.map((name) => ({ name, team: null, seed: null, checkedIn: true })),
    thirdPlaceMatch: false,
    seeded: false,
    seedValue: null,
    settings: { allowDraws: true },
    generateBracketNow: false,
    custom: {
      groups: [
        { name: 'Group A', teamIndexes: [0, 1, 2] },
        { name: 'Group B', teamIndexes: [3, 4, 5] },
      ],
      groupGames: [
        { a: 0, b: 1 },
        { a: 0, b: 2 },
        { a: 1, b: 2 },
        { a: 3, b: 4 },
        { a: 3, b: 5 },
        { a: 4, b: 5 },
      ],
      rounds: [
        {
          name: 'Semifinals',
          games: [
            { a: { kind: 'group-rank', groupIndex: 0, rank: 1 }, b: { kind: 'group-rank', groupIndex: 1, rank: 2 } },
            { a: { kind: 'group-rank', groupIndex: 1, rank: 1 }, b: { kind: 'group-rank', groupIndex: 0, rank: 2 } },
          ],
        },
        {
          name: 'Placements',
          games: [
            { a: { kind: 'winner-of', game: 6 }, b: { kind: 'winner-of', game: 7 }, winnerPlace: 1, loserPlace: 2 },
            { a: { kind: 'loser-of', game: 6 }, b: { kind: 'loser-of', game: 7 }, winnerPlace: 3, loserPlace: 4 },
          ],
        },
      ],
    },
    ...overrides,
  };
}

function createCustom(store: TestStore['store'], input: CreateTournamentInput): void {
  run(store, adminCtx(store), (state, c, mut) => {
    createTournament(state, input, c, mut);
  });
}

function nameToId(state: TournamentState, name: string): string {
  const id = state.participantOrder.find((pid) => state.participants[pid]?.name === name);

  if (!id) throw new Error(`No participant named ${name}`);

  return id;
}

function gameBySides(state: TournamentState, aName: string, bName: string): string {
  const a = nameToId(state, aName);
  const b = nameToId(state, bName);

  const match = Object.values(state.matches).find(
    (entry) =>
      (entry.participantAId === a && entry.participantBId === b) ||
      (entry.participantAId === b && entry.participantBId === a),
  );

  if (!match) throw new Error(`No game ${aName} vs ${bName}`);

  return match.id;
}

function findRoundGame(state: TournamentState, roundName: string, position: number): string {
  const match = Object.values(state.matches).find(
    (entry) => entry.roundName === roundName && entry.position === position && entry.custom?.groupId === null,
  );

  if (!match) throw new Error(`No game ${roundName} #${position + 1}`);

  return match.id;
}

function playGroupStage(store: TestStore['store'], field = '1'): void {
  for (const [a, b] of [
    ['A1', 'A2'],
    ['A1', 'A3'],
    ['A2', 'A3'],
    ['B1', 'B2'],
    ['B1', 'B3'],
    ['B2', 'B3'],
  ] as const) {
    playMatch(store, gameBySides(store.state, a, b), field, 3, 1);
  }
}

/** A1 and A2 finish level on 4 points, with identical goal difference and goals. */
function playTiedGroupA(store: TestStore['store']): void {
  playMatch(store, gameBySides(store.state, 'A1', 'A2'), '1', 1, 1);
  playMatch(store, gameBySides(store.state, 'A1', 'A3'), '1', 2, 0);
  playMatch(store, gameBySides(store.state, 'A2', 'A3'), '1', 2, 0);
}

function playGroupB(store: TestStore['store']): void {
  playMatch(store, gameBySides(store.state, 'B1', 'B2'), '1', 3, 1);
  playMatch(store, gameBySides(store.state, 'B1', 'B3'), '1', 3, 1);
  playMatch(store, gameBySides(store.state, 'B2', 'B3'), '1', 3, 1);
}

describe('custom tournament', () => {
  it('stores the authored structure: locked group games in round 1, unlocked round games after', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    const state = test.store.state;

    expect(state.custom?.groupOrder).toHaveLength(2);
    expect(Object.keys(state.custom?.groups ?? {})).toHaveLength(2);
    // 6 group games + 2 semifinals + 2 placement games.
    expect(Object.keys(state.matches)).toHaveLength(10);
    expect(state.matchOrder).toHaveLength(10);

    for (const match of Object.values(state.matches)) {
      if (match.custom?.groupId) {
        expect(match.round).toBe(1);
        expect(match.roundName).toBe('Group stage');
        expect(match.locked).toBe(true);
        // READY in the queue or ASSIGNED to a field by the preload: both open.
        expect(['READY', 'ASSIGNED']).toContain(match.state);
      } else {
        expect(match.round).toBeGreaterThanOrEqual(2);
        expect(match.locked).toBe(false);
      }
    }

    // The final is fed by both semifinal winners, and the wiring mirrors it.
    const finalId = findRoundGame(state, 'Placements', 0);
    const semifinalId = findRoundGame(state, 'Semifinals', 0);
    const final = state.matches[finalId];

    expect(final?.slotA).toEqual({ kind: 'winner-of', matchId: semifinalId });
    expect(final?.slotB).toEqual({ kind: 'winner-of', matchId: findRoundGame(state, 'Semifinals', 1) });
    expect(state.matches[semifinalId]?.nextWinMatchId).toBe(finalId);
  });

  it('leaves authored round games on all fields of a two-field event', async () => {
    const test = await makeStore();
    createCustom(
      test.store,
      customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3'], { fieldsToPlay: ['1', '2'] }),
    );
    const state = test.store.state;
    const roundGames = Object.values(state.matches).filter((match) => match.custom && !match.custom.groupId);

    expect(roundGames).toHaveLength(4);
    expect(roundGames.every((match) => match.fieldId === null)).toBe(true);
    expect(roundGames.every((match) => homeFieldOf(state, match) === null)).toBe(true);
    // They are not field-owned: neither desk's own queue claims them. Slots
    // fed by group rankings are still TBD here, so they wait in the shared
    // pool until those results arrive.
    expect(roundGames.every((match) => fieldQueue(state, '1').every((row) => row.id !== match.id))).toBe(true);
    expect(roundGames.every((match) => fieldQueue(state, '2').every((row) => row.id !== match.id))).toBe(true);
  });

  it('publishes a completed group ranking and fills the round games waiting on it', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // Round games wait: no group has finished yet.
    const semiId = findRoundGame(test.store.state, 'Semifinals', 0);

    expect(test.store.state.matches[semiId]?.participantAId).toBeNull();
    expect(test.store.state.matches[semiId]?.state).toBe('WAITING');

    // Group A plays out: A1 wins the group.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A2'), '1', 3, 1);
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A3'), '1', 3, 1);
    playMatch(test.store, gameBySides(test.store.state, 'A2', 'A3'), '1', 3, 1);

    const custom = test.store.state.custom;
    const groupA = custom?.groupOrder[0] ?? '';
    const rows = custom?.tables[groupA] ?? [];

    expect(rows[0]?.points).toBe(6);
    expect(rows[0]?.teamId).toBe(nameToId(test.store.state, 'A1'));
    expect(custom?.rankings[groupA]).toEqual(rows.map((row) => row.teamId));

    // The semifinal fed by A1 vs B2 knows its Group A side now, and only that one.
    const updated = test.store.state.matches[semiId];

    expect(updated?.participantAId).toBe(nameToId(test.store.state, 'A1'));
    expect(updated?.participantBId).toBeNull();
    expect(updated?.state).toBe('WAITING');
  });

  it('fills winner-of slots, assigns the final places and crowns the champion', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playGroupStage(test.store);

    // The semifinals are playable now: A1 vs B2, B1 vs A2. A1 and B1 win.
    playMatch(test.store, findRoundGame(test.store.state, 'Semifinals', 0), '1', 3, 1);
    playMatch(test.store, findRoundGame(test.store.state, 'Semifinals', 1), '1', 3, 1);

    const finalId = findRoundGame(test.store.state, 'Placements', 0);
    const final = test.store.state.matches[finalId];

    // Group winners A1 and B1 reached the final through the semifinals.
    expect(final?.participantAId).toBe(nameToId(test.store.state, 'A1'));
    expect(final?.participantBId).toBe(nameToId(test.store.state, 'B1'));

    playMatch(test.store, finalId, '1', 3, 2);

    // Only the played placement games have spoken: places 3 and 4 wait for
    // the third-place game.
    expect((test.store.state.custom?.places ?? []).map((entry) => entry.place)).toEqual([1, 2]);

    playMatch(test.store, findRoundGame(test.store.state, 'Placements', 1), '1', 3, 1);

    const places = test.store.state.custom?.places ?? [];

    expect(places.map((entry) => `${entry.place}:${entry.teamId}`)).toEqual([
      `1:${nameToId(test.store.state, 'A1')}`,
      `2:${nameToId(test.store.state, 'B1')}`,
      `3:${nameToId(test.store.state, 'B2')}`,
      `4:${nameToId(test.store.state, 'A2')}`,
    ]);
    expect(test.store.state.tournament?.championId).toBe(nameToId(test.store.state, 'A1'));

    // The archived statistics can show those same places after the event has
    // been filed and the live custom state is gone.
    const results = computeResults(test.store.state);

    expect(results.finalPlaces).toEqual([
      { place: 1, participantId: nameToId(test.store.state, 'A1'), name: 'A1' },
      { place: 2, participantId: nameToId(test.store.state, 'B1'), name: 'B1' },
      { place: 3, participantId: nameToId(test.store.state, 'B2'), name: 'B2' },
      { place: 4, participantId: nameToId(test.store.state, 'A2'), name: 'A2' },
    ]);
    expect(results.rows.slice(0, 4).map((row) => [row.place, row.name])).toEqual([
      [1, 'A1'],
      [2, 'B1'],
      [3, 'B2'],
      [4, 'A2'],
    ]);

    // Correcting a game whose consequences already ran is refused.
    const semiId = findRoundGame(test.store.state, 'Semifinals', 0);
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      const match = s.matches[semiId];

      if (!match) throw new Error('missing semifinal');
      expect(() => correctScore(s, match, 0, 3, c, mut, null)).toThrow(EngineError);
    });
  });

  it('creates a custom tournament from the wizard with group draws enabled', () => {
    const prepared = buildEffectiveSetup({
      ...createDraft(),
      name: 'Group Cup',
      format: 'custom-tournament',
      fieldNames: ['Field 1'],
      fieldBulk: ['Team A\nTeam B'],
      customGroups: [{ name: 'Group A', csv: 'Team A\nTeam B', fieldId: null }],
      customGroupGames: [{ a: 'team a|', b: 'team b|' }],
      customRounds: [],
    });

    if ('error' in prepared) throw new Error(prepared.error);
    expect(prepared.settings.allowDraws).toBe(true);
  });

  it('lets group games draw but refuses a level round game', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // A level group game is a legal 1-point-each result.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A2'), '1', 2, 2);
    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const rows = test.store.state.custom?.tables[groupA] ?? [];

    expect(rows.find((row) => row.teamId === nameToId(test.store.state, 'A1'))?.drawn).toBe(1);

    // The rest of the group stage is decided, with no points tie left behind.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A3'), '1', 3, 0);
    playMatch(test.store, gameBySides(test.store.state, 'A2', 'A3'), '1', 1, 1);
    playMatch(test.store, gameBySides(test.store.state, 'B1', 'B2'), '1', 3, 1);
    playMatch(test.store, gameBySides(test.store.state, 'B1', 'B3'), '1', 3, 1);
    playMatch(test.store, gameBySides(test.store.state, 'B2', 'B3'), '1', 3, 1);

    // A level round game is not a result: the host must pick a winner, force
    // or not -- it feeds a slot downstream.
    const semiId = findRoundGame(test.store.state, 'Semifinals', 0);
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      const match = s.matches[semiId];

      if (!match) throw new Error('missing semifinal');
      match.scoreA = 1;
      match.scoreB = 1;
      match.state = 'RUNNING';
      expect(() => finishMatch(s, { matchId: semiId, winner: null, force: true }, c, mut)).toThrow(/Choose the winner/);
    });
  });

  it('withholds a level group ranking until the 4-metre shootout is decided', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playTiedGroupA(test.store);
    playGroupB(test.store);

    const state = test.store.state;
    const groupA = state.custom?.groupOrder[0] ?? '';
    const groupB = state.custom?.groupOrder[1] ?? '';
    const a1 = nameToId(state, 'A1');
    const a2 = nameToId(state, 'A2');
    const a3 = nameToId(state, 'A3');

    expect(state.custom?.tables[groupA]?.map((row) => row.points)).toEqual([4, 4, 0]);
    expect(state.custom?.tables[groupA]?.filter((row) => row.status === 'tied').map((row) => row.teamId)).toEqual([a1, a2]);
    expect(pendingCustomTies(state)).toEqual([{ groupId: groupA, groupName: 'Group A', aId: a1, bId: a2 }]);
    // Group B is decided and publishes; Group A holds everything that reads it.
    expect(state.custom?.rankings[groupA]).toBeUndefined();
    expect(state.custom?.rankings[groupB]).toHaveLength(3);

    const semiId = findRoundGame(state, 'Semifinals', 0);

    expect(state.matches[semiId]?.participantAId).toBeNull();
    expect(state.matches[semiId]?.state).toBe('WAITING');

    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a2, loserId: a1 }, c, mut);
    });

    const after = test.store.state;
    const custom = after.custom;

    expect(custom?.tieBreaks).toEqual([{ groupId: groupA, winnerId: a2, loserId: a1 }]);
    expect(custom?.tables[groupA]?.map((row) => row.teamId)).toEqual([a2, a1, a3]);
    expect(custom?.rankings[groupA]).toEqual([a2, a1, a3]);
    expect(custom?.tables[groupA]?.every((row) => row.status !== 'tied')).toBe(true);
    expect(pendingCustomTies(after)).toEqual([]);
    expect(after.matches[semiId]?.participantAId).toBe(a2);
    expect(after.matches[semiId]?.state).toBe('READY');

    // A stale second click cannot rewrite the published ranking.
    run(test.store, ctx, (s, c, mut) => {
      expect(() => resolveCustomTieBreak(s, { groupId: groupA, winnerId: a2, loserId: a1 }, c, mut)).toThrow(
        /already settled/,
      );
      void mut;
    });

    // A reset withdraws the answers along with the derived rankings.
    run(test.store, ctx, (s, c, mut) => {
      resetTournament(s, c, mut);
    });

    expect(test.store.state.custom?.tieBreaks).toEqual([]);
  });

  it('lets goal difference break an equal-points group without a shootout', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // A1 and A2 both finish on 4 points, but A1 conceded fewer.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A2'), '1', 1, 1);
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A3'), '1', 3, 0);
    playMatch(test.store, gameBySides(test.store.state, 'A2', 'A3'), '1', 2, 0);
    playGroupB(test.store);

    const state = test.store.state;
    const groupA = state.custom?.groupOrder[0] ?? '';
    const a1 = nameToId(state, 'A1');
    const a2 = nameToId(state, 'A2');
    const a3 = nameToId(state, 'A3');

    expect(state.custom?.tables[groupA]?.map((row) => row.points)).toEqual([4, 4, 0]);
    expect(state.custom?.tables[groupA]?.map((row) => row.goalDiff)).toEqual([3, 2, -5]);
    expect(pendingCustomTies(state)).toEqual([]);
    expect(state.custom?.tables[groupA]?.every((row) => row.status !== 'tied')).toBe(true);
    // The better goal difference takes the place the shootout would have decided.
    expect(state.custom?.rankings[groupA]).toEqual([a1, a2, a3]);
    expect(state.matches[findRoundGame(state, 'Semifinals', 0)]?.participantAId).toBe(a1);
  });

  it('holds group 2 back until its shootout is decided, then fills both semifinals', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // Group A has a clear winner; B1/B2 finish level on points and GD.
    for (const [a, b] of [
      ['A1', 'A2'],
      ['A1', 'A3'],
      ['A2', 'A3'],
    ] as const) {
      playMatch(test.store, gameBySides(test.store.state, a, b), '1', 3, 1);
    }

    playMatch(test.store, gameBySides(test.store.state, 'B1', 'B2'), '1', 1, 1);
    playMatch(test.store, gameBySides(test.store.state, 'B1', 'B3'), '1', 3, 0);
    playMatch(test.store, gameBySides(test.store.state, 'B2', 'B3'), '1', 3, 0);

    const state = test.store.state;
    const [groupA, groupB] = state.custom?.groupOrder ?? [];
    const [a1, a2, b1, b2, b3] = ['A1', 'A2', 'B1', 'B2', 'B3'].map((name) => nameToId(state, name));
    const ctx = adminCtx(test.store);

    expect(pendingCustomTies(state)).toEqual([
      { groupId: groupB, groupName: 'Group B', aId: b1, bId: b2 },
    ]);
    expect(state.custom?.rankings[groupA]).toHaveLength(3);
    expect(state.custom?.rankings[groupB]).toBeUndefined();

    // Semifinal 1 is A#1 vs B#2 -- one side known, one side held back.
    const first = findRoundGame(state, 'Semifinals', 0);
    const second = findRoundGame(state, 'Semifinals', 1);

    expect(state.matches[first]?.participantAId).toBe(a1);
    expect(state.matches[first]?.participantBId).toBeNull();
    expect(state.matches[second]?.participantAId).toBeNull();
    expect(state.matches[second]?.participantBId).toBe(a2);

    run(test.store, ctx, (s, c, m) => {
      resolveCustomTieBreak(s, { groupId: groupB, winnerId: b2 ?? '', loserId: b1 ?? '' }, c, m);
    });

    const after = test.store.state;

    expect(after.custom?.rankings[groupB]).toEqual([b2, b1, b3]);
    // The shootout winner takes B#1; the loser drops to B#2.
    expect(after.matches[first]?.participantBId).toBe(b1);
    expect(after.matches[second]?.participantAId).toBe(b2);
    expect(after.matches[first]?.state).toBe('READY');
    expect(after.matches[second]?.state).toBe('READY');
  });

  it('releases a field when a correction withdraws the ranking its game waited on', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playGroupStage(test.store);

    const semiId = findRoundGame(test.store.state, 'Semifinals', 0);
    const ctx = adminCtx(test.store);

    // The semifinal is fully filled and already sitting on Field 2.
    expect(test.store.state.fields['2']).toBeDefined();
    run(test.store, ctx, (s, c, m) => {
      assignMatchToField(s, semiId, '2', c, m);
    });
    expect(test.store.state.fields['2']?.matchId).toBe(semiId);

    // Correcting a Group B game makes B1/B2 level, withdrawing Group B's ranking.
    const b1b2 = gameBySides(test.store.state, 'B1', 'B2');
    const match = test.store.state.matches[b1b2];

    if (!match) throw new Error('missing group game');
    run(test.store, ctx, (s, c, m) => {
      correctScore(s, s.matches[b1b2] ?? match, 1, 1, c, m, null);
    });

    const after = test.store.state;

    // Correcting a finished group game reopens it, so Group B has no published
    // ranking at all while the correction is being confirmed.
    expect(after.custom?.rankings[after.custom.groupOrder[1] ?? '']).toBeUndefined();
    expect(after.matches[semiId]?.participantBId).toBeNull();
    // The half-filled game leaves the field instead of haunting Field 2's queue.
    expect(after.matches[semiId]?.state).toBe('WAITING');
    expect(after.matches[semiId]?.fieldId).toBeNull();
    expect(after.fields['2']?.matchId).toBeNull();
  });

  it('asks once per adjacent pair in a three-way tie', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // A level round robin: all three teams on 2 points with the same goals.
    for (const [a, b] of [
      ['A1', 'A2'],
      ['A1', 'A3'],
      ['A2', 'A3'],
    ] as const) {
      playMatch(test.store, gameBySides(test.store.state, a, b), '1', 1, 1);
    }

    playGroupB(test.store);

    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const [a1, a2, a3] = ['A1', 'A2', 'A3'].map((name) => nameToId(test.store.state, name));
    const ctx = adminCtx(test.store);

    expect(pendingCustomTies(test.store.state).map((tie) => [tie.aId, tie.bId])).toEqual([
      [a1, a2],
      [a2, a3],
    ]);

    const tiedIds = (): string[] =>
      (test.store.state.custom?.tables[groupA] ?? [])
        .filter((row) => row.status === 'tied')
        .map((row) => row.teamId)
        .sort();

    expect(tiedIds()).toEqual([a1, a2, a3].sort());

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a2 ?? '', loserId: a1 ?? '' }, c, mut);
    });
    expect(pendingCustomTies(test.store.state).map((tie) => [tie.aId, tie.bId])).toEqual([[a2, a3]]);
    // Only the two teams of the open pair stay flagged; the outer pair needs no game.
    expect(tiedIds()).toEqual([a2, a3].sort());

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a3 ?? '', loserId: a2 ?? '' }, c, mut);
    });
    expect(pendingCustomTies(test.store.state)).toEqual([]);
    expect(tiedIds()).toEqual([]);
    expect(test.store.state.custom?.rankings[groupA]).toEqual([a3, a2, a1]);
  });

  it('clears the tied flags when the two shootouts leave the same row order', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // A level round robin: all three teams on 2 points with the same goals.
    for (const [a, b] of [
      ['A1', 'A2'],
      ['A1', 'A3'],
      ['A2', 'A3'],
    ] as const) {
      playMatch(test.store, gameBySides(test.store.state, a, b), '1', 1, 1);
    }

    playGroupB(test.store);

    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const [a1, a2, a3] = ['A1', 'A2', 'A3'].map((name) => nameToId(test.store.state, name));
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a1 ?? '', loserId: a2 ?? '' }, c, mut);
    });
    expect(test.store.state.custom?.tables[groupA]?.map((row) => row.teamId)).toEqual([a1, a3, a2]);

    // A3 beats A2: the order stays A1, A3, A2, and both shootouts are answered.
    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a3 ?? '', loserId: a2 ?? '' }, c, mut);
    });

    const rows = test.store.state.custom?.tables[groupA] ?? [];

    expect(rows.map((row) => row.teamId)).toEqual([a1, a3, a2]);
    expect(rows.some((row) => row.status === 'tied')).toBe(false);
    expect(pendingCustomTies(test.store.state)).toEqual([]);
    expect(test.store.state.custom?.rankings[groupA]).toEqual([a1, a3, a2]);
  });

  it('lets the admin set a group order by hand and return to automatic', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playTiedGroupA(test.store);
    playGroupB(test.store);

    const state = test.store.state;
    const groupA = state.custom?.groupOrder[0] ?? '';
    const [a1, a2, a3] = ['A1', 'A2', 'A3'].map((name) => nameToId(state, name));
    const ctx = adminCtx(test.store);

    // The level group is still waiting for its shootout and has no ranking.
    expect(pendingCustomTies(state).map((tie) => tie.groupId)).toEqual([groupA]);
    expect(state.custom?.rankings[groupA]).toBeUndefined();

    run(test.store, ctx, (s, c, mut) => {
      setGroupOrder(s, { groupId: groupA, teamIds: [a3 ?? '', a2 ?? '', a1 ?? ''] }, c, mut);
    });

    const after = test.store.state;

    expect(after.custom?.tables[groupA]?.map((row) => row.teamId)).toEqual([a3, a2, a1]);
    expect(after.custom?.tables[groupA]?.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(after.custom?.tables[groupA]?.every((row) => row.status !== 'tied')).toBe(true);
    expect(pendingCustomTies(after)).toEqual([]);
    expect(after.custom?.rankings[groupA]).toEqual([a3, a2, a1]);
    // The semifinal that reads first place now names the team the admin put first.
    expect(after.matches[findRoundGame(after, 'Semifinals', 0)]?.participantAId).toBe(a3);

    // An incomplete order is refused before it can hide a team.
    run(test.store, ctx, (s, c, mut) => {
      expect(() => setGroupOrder(s, { groupId: groupA, teamIds: [a1 ?? ''] }, c, mut)).toThrow(/every team/);
    });

    // Clearing the override returns the table and the ranking to the engine.
    run(test.store, ctx, (s, c, mut) => {
      setGroupOrder(s, { groupId: groupA, teamIds: null }, c, mut);
    });

    const restored = test.store.state;

    expect(restored.custom?.rankings[groupA]).toBeUndefined();
    expect(pendingCustomTies(restored).map((tie) => tie.groupId)).toEqual([groupA]);
    expect(restored.custom?.tables[groupA]?.some((row) => row.status === 'tied')).toBe(true);
  });

  it('keeps a shootout answer across a store close and re-open', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playTiedGroupA(test.store);
    playGroupB(test.store);

    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const a1 = nameToId(test.store.state, 'A1');
    const a2 = nameToId(test.store.state, 'A2');
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a2, loserId: a1 }, c, mut);
    });

    const before = test.store.state.custom;
    const dir = test.dir;

    await test.store.flush();
    await test.store.adapter.close();
    stores.length = 0;

    const reopened = await TournamentStore.open(dir);

    stores.push({
      store: reopened,
      dir,
      dispose: async () => {
        await reopened.flush();
        await reopened.adapter.close();
      },
    });

    expect(reopened.state.custom?.tieBreaks).toEqual(before?.tieBreaks);
    expect(pendingCustomTies(reopened.state)).toEqual([]);
  });

  it('clears a stale tied flag when a saved table is loaded again', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playTiedGroupA(test.store);
    playGroupB(test.store);

    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const [a1, a2, a3] = ['A1', 'A2', 'A3'].map((name) => nameToId(test.store.state, name));
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      resolveCustomTieBreak(s, { groupId: groupA, winnerId: a1 ?? '', loserId: a2 ?? '' }, c, mut);
    });

    // Simulate a snapshot saved by the old build, which kept the tied flags.
    for (const row of test.store.state.custom?.tables[groupA] ?? []) row.status = 'tied';

    const dir = test.dir;

    await test.store.flush();
    await test.store.adapter.close();
    stores.length = 0;

    const reopened = await TournamentStore.open(dir);

    stores.push({
      store: reopened,
      dir,
      dispose: async () => {
        await reopened.flush();
        await reopened.adapter.close();
      },
    });

    const rows = reopened.state.custom?.tables[groupA] ?? [];

    expect(rows.map((row) => row.teamId)).toEqual([a1, a2, a3]);
    expect(rows.some((row) => row.status === 'tied')).toBe(false);
    expect(reopened.state.custom?.rankings[groupA]).toEqual([a1, a2, a3]);
  });

  it('removes a waiting game and cleans the feeder wiring, but not a finished one', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playGroupStage(test.store);

    // The third-place game is still waiting: removable, wiring cleaned.
    const thirdPlaceId = findRoundGame(test.store.state, 'Placements', 1);
    const semifinalId = findRoundGame(test.store.state, 'Semifinals', 0);
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      removeCustomGame(s, thirdPlaceId, c, mut);
    });

    expect(test.store.state.matches[thirdPlaceId]).toBeUndefined();
    expect(test.store.state.matchOrder).not.toContain(thirdPlaceId);
    // The semifinal no longer claims a loser slot anywhere.
    expect(test.store.state.matches[semifinalId]?.nextLoseMatchId).toBeNull();

    // A finished game is part of the results: not removable.
    const finishedId = gameBySides(test.store.state, 'A1', 'A2');

    run(test.store, ctx, (s, c, mut) => {
      expect(() => removeCustomGame(s, finishedId, c, mut)).toThrow(/no longer be removed/);
      void mut;
    });
  });

  it('keeps the structure on a reset but withdraws the derived answers', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playGroupStage(test.store);

    expect(Object.keys(test.store.state.custom?.rankings ?? {})).toHaveLength(2);

    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      resetTournament(s, c, mut);
    });

    const custom = test.store.state.custom;

    expect(custom?.groupOrder).toHaveLength(2);
    expect(custom?.rankings).toEqual({});
    expect(custom?.places).toEqual([]);
    expect(test.store.state.tournament?.championId).toBeNull();
    expect(Object.values(test.store.state.matches).every((match) => match.scoreA === 0 && match.scoreB === 0)).toBe(true);
  });

  it('survives a store close and re-open', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A2'), '1', 3, 1);

    const before = test.store.state.custom;
    const dir = test.dir;

    await test.store.flush();
    await test.store.adapter.close();
    stores.length = 0;

    const reopened = await TournamentStore.open(dir);

    stores.push({
      store: reopened,
      dir,
      dispose: async () => {
        await reopened.flush();
        await reopened.adapter.close();
      },
    });

    const after = reopened.state.custom;

    expect(after?.groupOrder).toEqual(before?.groupOrder);
    expect(Object.keys(after?.groups ?? {})).toEqual(Object.keys(before?.groups ?? {}));
    expect(Object.keys(reopened.state.matches)).toHaveLength(10);

    const groupA = after?.groupOrder[0] ?? '';

    expect((after?.tables[groupA] ?? []).map((row) => row.teamId)).toEqual(
      (before?.tables[groupA] ?? []).map((row) => row.teamId),
    );
  });

  it('refuses a group game across two groups', async () => {
    const test = await makeStore();
    const input = customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);

    if (input.custom) input.custom.groupGames = [{ a: 0, b: 3 }];

    expect(() => createCustom(test.store, input)).toThrow(/same group/);
  });
});

/* ------------------------------------------------------------------ */
/* Final places: Verlängerung, then shootout                           */
/* ------------------------------------------------------------------ */

describe('final-place ties', () => {
  /** Reach the final with a level score and the regulation clock expired. */
  async function levelFinal(bScore: number): Promise<{ test: TestStore; finalId: string; ctx: ReturnType<typeof adminCtx> }> {
    const test = await makeStore();

    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));
    playGroupStage(test.store);
    playMatch(test.store, findRoundGame(test.store.state, 'Semifinals', 0), '1', 3, 1);
    playMatch(test.store, findRoundGame(test.store.state, 'Semifinals', 1), '1', 3, 1);

    const finalId = findRoundGame(test.store.state, 'Placements', 0);
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, m) => {
      const match = s.matches[finalId];

      if (!match) throw new Error('missing final');
      assignMatchToField(s, finalId, '1', c, m);
      updateScore(s, match, 'A', 2, c, m);
      updateScore(s, match, 'B', bScore, c, m);
      // Full time: the second half is over and the board reads 0:00.
      match.timer.period = 2;
      match.timer.elapsedMs = match.timer.durationSec * 1000;
      match.timer.periodStartElapsedMs = match.timer.elapsedMs - match.timer.periodDurationSec * 1000;
      match.timer.running = false;
      match.timer.anchorAt = null;
      match.timer.expired = true;
      m.matches.add(finalId);
    });

    expect(isCustomPlacementGame(test.store.state.matches[finalId])).toBe(true);

    return { test, finalId, ctx };
  }

  it('lets the host decide a level final-place game without extra time', async () => {
    const { test, finalId, ctx } = await levelFinal(2);
    const match = test.store.state.matches[finalId];

    expect(customOvertimeSeconds(match!)).toBe(match!.timer.periodDurationSec);
    expect(pendingCustomPlaceTies(test.store.state).map((tie) => [tie.matchId, tie.stage])).toEqual([[finalId, 'overtime']]);

    // No silent draw: a winner is still required, but no extra time is forced.
    expect(() =>
      run(test.store, ctx, (s, c, m) => {
        finishMatch(s, { matchId: finalId, winner: null, force: false }, c, m);
      }),
    ).toThrow(/winner/i);

    run(test.store, ctx, (s, c, m) => {
      finishMatch(s, { matchId: finalId, winner: 'A', force: false }, c, m);
    });

    expect(test.store.state.matches[finalId]?.state).toBe('FINISHED');
    expect(test.store.state.matches[finalId]?.overtime).toBeNull();
    expect(test.store.state.custom?.places.find((place) => place.place === 1)?.teamId).toBe(
      match?.participantAId,
    );
  });

  it('adds the extra-time goals to the score and awards the place once decided', async () => {
    const { test, finalId, ctx } = await levelFinal(2);

    run(test.store, ctx, (s, c, m) => {
      recordCustomPlacementOvertime(s, { matchId: finalId, extraA: 1, extraB: 0 }, c, m);
    });

    const after = test.store.state.matches[finalId];

    expect(after?.scoreA).toBe(3);
    expect(after?.scoreB).toBe(2);
    expect(after?.overtime).toEqual({
      regulationA: 2,
      regulationB: 2,
      durationSec: customOvertimeSeconds(after!),
    });
    expect(after?.timer.running).toBe(true);
    expect(after?.timer.expired).toBe(false);
    expect(after?.timer.periodDurationSec).toBe(customOvertimeSeconds(after!));
    expect(after?.timer.periodStartElapsedMs).toBe(after?.timer.elapsedMs);
    expect(pendingCustomPlaceTies(test.store.state)).toEqual([]);

    run(test.store, ctx, (s, c, m) => {
      finishMatch(s, { matchId: finalId, winner: null, force: false }, c, m);
    });

    expect(test.store.state.custom?.places.find((place) => place.place === 1)?.teamId).toBe(
      after?.participantAId,
    );
  });

  it('still lets the host pick a winner when the Verlängerung is level too', async () => {
    const { test, finalId, ctx } = await levelFinal(2);

    run(test.store, ctx, (s, c, m) => {
      recordCustomPlacementOvertime(s, { matchId: finalId, extraA: 0, extraB: 0 }, c, m);
    });

    const match = test.store.state.matches[finalId];

    expect(customOvertimeLevel(match!)).toBe(true);
    expect(pendingCustomPlaceTies(test.store.state).map((tie) => [tie.matchId, tie.stage])).toEqual([
      [finalId, 'shootout'],
    ]);

    expect(() =>
      run(test.store, ctx, (s, c, m) => {
        finishMatch(s, { matchId: finalId, winner: null, force: false }, c, m);
      }),
    ).toThrow(/winner/i);

    run(test.store, ctx, (s, c, m) => {
      finishMatch(s, { matchId: finalId, winner: 'A', force: false }, c, m);
    });

    expect(test.store.state.custom?.places.find((place) => place.place === 2)?.teamId).toBe(
      match?.participantBId,
    );
  });

  it('refuses a second Verlängerung and rejects a game that is no longer level', async () => {
    const { test, finalId, ctx } = await levelFinal(1);

    expect(() =>
      run(test.store, ctx, (s, c, m) => {
        recordCustomPlacementOvertime(s, { matchId: finalId, extraA: 1, extraB: 0 }, c, m);
      }),
    ).toThrow(/level/);

    // A decided game finishes normally, with no Verlängerung on the match.
    run(test.store, ctx, (s, c, m) => {
      finishMatch(s, { matchId: finalId, winner: null, force: false }, c, m);
    });
    expect(test.store.state.matches[finalId]?.overtime).toBeNull();
  });
});

describe('custom tournament side changes', () => {
  it('is an operator command scoped to a field', () => {
    expect(COMMANDS['match.swapSides'].permission).toBe('operator');
    expect(COMMANDS['match.swapSides'].fieldScoped).toBe(true);
  });

  it('changes ends at half-time without moving scores between teams', async () => {
    const test = await makeStore();
    const input = customInput(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']);

    if (!input.custom) throw new Error('The fixture has no custom structure');
    input.custom.sideChange = true;
    createCustom(test.store, input);

    const matchId = test.store.state.matchOrder[0];
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (state, c, mut) => {
      assignMatchToField(state, matchId, '1', c, mut);
      startMatch(state, matchId, '1', c, mut);
      updateScore(state, state.matches[matchId], 'A', 3, c, mut);
    });

    const before = test.store.state.matches[matchId];

    expect(before.custom?.sideChange).toBe(true);
    expect(before.custom?.sidesSwapped).toBe(false);

    run(test.store, ctx, (state, c, mut) => {
      endHalf(state, matchId, c, mut);
      startSecondHalf(state, matchId, c, mut);
    });

    const after = test.store.state.matches[matchId];

    expect(after.custom?.sidesSwapped).toBe(true);
    expect(after.scoreA).toBe(before.scoreA);
    expect(after.scoreB).toBe(before.scoreB);
    expect(after.participantAId).toBe(before.participantAId);
    expect(after.participantBId).toBe(before.participantBId);
    expect(after.halftimeScore).toEqual({ a: 3, b: 0 });
  });

  it('lets the host change sides by hand and toggles back', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']));
    const matchId = test.store.state.matchOrder[0];
    const ctx = adminCtx(test.store);

    expect(test.store.state.matches[matchId].custom?.sidesSwapped).toBe(false);

    run(test.store, ctx, (state, _c, mut) => {
      swapSides(state, matchId, mut);
    });
    expect(test.store.state.matches[matchId].custom?.sidesSwapped).toBe(true);

    run(test.store, ctx, (state, _c, mut) => {
      swapSides(state, matchId, mut);
    });
    expect(test.store.state.matches[matchId].custom?.sidesSwapped).toBe(false);
  });
});

describe('the group named on a queue row', () => {
  it('names each group game\'s own group when the tournament has several', async () => {
    const test = await makeStore();

    createCustom(test.store, customInput(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']));

    const state = test.store.state;
    const groupGames = Object.values(state.matches).filter((match) => match.custom?.groupId);

    // Every group game shares the one "Group stage" round, so the name is the
    // only thing on the row that says which table the game counts for.
    expect(new Set(groupGames.map((match) => match.roundName))).toEqual(new Set(['Group stage']));
    expect(new Set(groupGames.map((match) => groupLabelOfMatch(state, match)))).toEqual(
      new Set(['Group A', 'Group B']),
    );
  });

  it('says nothing while the tournament plays a single group', async () => {
    const test = await makeStore();

    const input = customInput(['Alpha', 'Bravo', 'Charlie'], {
      custom: {
        groups: [{ name: 'Group A', teamIndexes: [0, 1, 2] }],
        groupGames: [
          { a: 0, b: 1 },
          { a: 0, b: 2 },
          { a: 1, b: 2 },
        ],
        rounds: [],
      },
    });

    createCustom(test.store, input);

    const state = test.store.state;
    const groupGames = Object.values(state.matches).filter((match) => match.custom?.groupId);

    expect(groupGames).not.toHaveLength(0);
    expect(groupGames.every((match) => groupLabelOfMatch(state, match) === null)).toBe(true);
  });
});
