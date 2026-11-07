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
import { adminCtx, createTestStore, playMatch, run, type TestStore } from './helpers';
import { createTournament, resetTournament, type CreateTournamentInput } from '../src/backend/tournament/engine';
import { finishMatch } from '../src/backend/tournament/matchops';
import { correctScore } from '../src/backend/tournament/scoring';
import { removeCustomGame } from '../src/backend/tournament/customRounds';
import { EngineError } from '../src/backend/util/errors';
import { TournamentStore } from '../src/backend/store/store';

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

    // Correcting a game whose consequences already ran is refused.
    const semiId = findRoundGame(test.store.state, 'Semifinals', 0);
    const ctx = adminCtx(test.store);

    run(test.store, ctx, (s, c, mut) => {
      const match = s.matches[semiId];

      if (!match) throw new Error('missing semifinal');
      expect(() => correctScore(s, match, 0, 3, c, mut, null)).toThrow(EngineError);
    });
  });

  it('lets group games draw but refuses a level round game', async () => {
    const test = await makeStore();
    createCustom(test.store, customInput(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']));

    // A level group game is a legal 1-point-each result.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A2'), '1', 2, 2);
    const groupA = test.store.state.custom?.groupOrder[0] ?? '';
    const rows = test.store.state.custom?.tables[groupA] ?? [];

    expect(rows.find((row) => row.teamId === nameToId(test.store.state, 'A1'))?.drawn).toBe(1);

    // The rest of the group stage is decided.
    playMatch(test.store, gameBySides(test.store.state, 'A1', 'A3'), '1', 3, 1);
    playMatch(test.store, gameBySides(test.store.state, 'A2', 'A3'), '1', 3, 1);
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
