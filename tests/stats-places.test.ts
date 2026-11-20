/**
 * The Results table's `#` column is `row.place`. It has to read 1..n on a
 * *running* tournament too: the old builder reserved 1/2/3 unconditionally and
 * started the remaining rows at 4, so a board with no champion yet showed the
 * first participant in 4th place.
 */
import { describe, expect, it } from 'vitest';
import { computeResults } from '../src/shared/stats';
import { createQuickTournament, createTestStore, playOutTournament, playMatch } from './helpers';

describe('result places', () => {
  it('numbers a fresh tournament from 1, even though no medal is decided', async () => {
    const { store, dispose } = await createTestStore('places-fresh');

    try {
      createQuickTournament(store, { participants: 8 });
      const results = computeResults(store.state);

      expect(results.rows.map((row) => row.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(results.champion).toBeNull();
    } finally {
      await dispose();
    }
  });

  it('keeps the numbering contiguous part way through the event', async () => {
    const { store, dispose } = await createTestStore('places-partial');

    try {
      createQuickTournament(store, { participants: 8 });
      const first = Object.values(store.state.matches).find((match) => match.state === 'READY');

      expect(first).toBeTruthy();
      playMatch(store, first!.id, '1', 3, 1);

      const results = computeResults(store.state);

      expect([...results.rows.map((row) => row.place)].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8,
      ]);
      expect(results.champion).toBeNull();
    } finally {
      await dispose();
    }
  });

  it('gives the champion first place and still fills 1..n when medals are decided', async () => {
    const { store, dispose } = await createTestStore('places-complete');

    try {
      createQuickTournament(store, { participants: 8, thirdPlaceMatch: false });
      playOutTournament(store);
      const results = computeResults(store.state);

      expect(results.champion).toBeTruthy();
      expect(results.rows.find((row) => row.participantId === results.champion?.id)?.place).toBe(1);
      expect([...results.rows.map((row) => row.place)].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8,
      ]);
    } finally {
      await dispose();
    }
  });

  it('does not skip a place when only the champion is known', async () => {
    const { store, dispose } = await createTestStore('places-champion-only');

    try {
      createQuickTournament(store, { participants: 4, thirdPlaceMatch: false });
      playOutTournament(store);
      // A third-place match cannot exist here, and the lower bracket does not
      // either, so only places 1 and 2 are specially assigned.
      const results = computeResults(store.state);

      expect(results.thirdPlace).toBeNull();
      expect([...results.rows.map((row) => row.place)].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([1, 2, 3, 4]);
    } finally {
      await dispose();
    }
  });
});
