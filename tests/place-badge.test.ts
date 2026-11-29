/**
 * The place shown beside a game in the queue has to be the same place the
 * result sheet will award, so these cases read the engine's own metadata
 * rather than inventing another ranking calculation.
 */
import { describe, expect, it } from 'vitest';
import type { Match, TournamentState } from '../src/shared/types';
import { decidedPlaces, placesDecidedBy } from '../src/shared/placeUtils';
import { fieldQueue, homeFieldOf, sharedQueue } from '../src/shared/matchUtils';

function match(over: Partial<Match> = {}): Match {
  // SAFETY: the helper only reads the place flags and format metadata set here.
  return { ...over } as Match;
}

function state(over: Partial<TournamentState> = {}): TournamentState {
  // SAFETY: the helper only reads the Radball final ranking from the state.
  return { ...over } as TournamentState;
}

function radballMeta(over: Partial<NonNullable<Match['radball']>>): NonNullable<Match['radball']> {
  // SAFETY: only the final key is read by the helper; the rest of the meta is inert.
  return { ...over } as NonNullable<Match['radball']>;
}

function customMeta(places: [number, number]): NonNullable<Match['custom']> {
  // SAFETY: only the place pair is read by the helper.
  return { places } as NonNullable<Match['custom']>;
}

describe('placesDecidedBy', () => {
  it('reads the pair off a knockout final and third-place match', () => {
    expect(placesDecidedBy(state(), match({ bracket: 'final', roundName: 'Final' }))).toEqual([1, 2]);
    expect(placesDecidedBy(state(), match({ bracket: 'reset', isGrandFinal: true }))).toEqual([1, 2]);
    expect(
      placesDecidedBy(state(), match({ bracket: 'third-place', isThirdPlace: true, roundName: '3rd Place Match' })),
    ).toEqual([3, 4]);
  });

  it('shows nothing for a game that only advances a team', () => {
    expect(placesDecidedBy(state(), match({ bracket: 'winners', roundName: 'Semifinals' }))).toBeNull();
    expect(placesDecidedBy(state(), match({ bracket: 'winners', roundName: 'Quarterfinals' }))).toBeNull();
  });

  it('reads a custom placement game straight from its metadata', () => {
    expect(placesDecidedBy(state(), match({ custom: customMeta([5, 6]) }))).toEqual([5, 6]);
  });

  it('reads a Radball World Cup placement off the final structure', () => {
    expect(placesDecidedBy(state(), match({ radball: radballMeta({ finalKey: 'PLACEMENT_9_10' }) }))).toEqual([
      9, 10,
    ]);
    expect(placesDecidedBy(state(), match({ radball: radballMeta({ finalKey: 'THIRD_PLACE' }) }))).toEqual([3, 4]);
    expect(placesDecidedBy(state(), match({ radball: radballMeta({ finalKey: 'FINAL' }) }))).toEqual([1, 2]);
    expect(placesDecidedBy(state(), match({ radball: radballMeta({ finalKey: 'SEMIFINAL_1' }) }))).toBeNull();
  });

  it('uses the ranking when the final phase has already been published', () => {
    const ranking = [
      { place: 5, matchId: 'm1', teamId: null, source: 'PLACEMENT_5_6' },
      { place: 6, matchId: 'm1', teamId: null, source: 'PLACEMENT_5_6' },
    ];

    const competition = state({
      // SAFETY: only ten.ranking is read by the helper.
      radball: { ten: { ranking } } as TournamentState['radball'],
    });

    expect(placesDecidedBy(competition, match({ id: 'm1', radball: radballMeta({ finalKey: 'FINAL' }) }))).toEqual([
      5, 6,
    ]);
  });

  it('does not mark Radball group games even though they carry the third-place flag', () => {
    expect(placesDecidedBy(state(), match({ isThirdPlace: true, bracket: 'winners', roundName: 'Group A' }))).toBeNull();
  });

  it('lists only the places a knockout has actually handed out', () => {
    const event = state({
      matches: {
        final: match({
          state: 'FINISHED',
          bracket: 'final',
          roundName: 'Final',
          winnerId: 'a',
          loserId: 'b',
        }),
        bronze: match({
          state: 'FINISHED',
          bracket: 'third-place',
          isThirdPlace: true,
          winnerId: 'c',
          loserId: 'd',
        }),
        open: match({ state: 'READY', bracket: 'winners', roundName: 'Semifinals' }),
      },
    });

    expect(decidedPlaces(event)).toEqual([
      { place: 1, teamId: 'a' },
      { place: 2, teamId: 'b' },
      { place: 3, teamId: 'c' },
      { place: 4, teamId: 'd' },
    ]);
    expect(decidedPlaces(state())).toEqual([]);
  });

  it('reads decided places from a Radball ranking or a custom place list', () => {
    const ranking = [
      { place: 2, teamId: 'b', source: 'FINAL', matchId: 'f' },
      { place: 1, teamId: 'a', source: 'FINAL', matchId: 'f' },
      { place: 3, teamId: null, source: 'THIRD_PLACE', matchId: 't' },
    ];

    const radball = state({
      // SAFETY: only ten.ranking is read by decidedPlaces.
      radball: { ten: { ranking } } as TournamentState['radball'],
    });

    expect(decidedPlaces(radball)).toEqual([
      { place: 1, teamId: 'a' },
      { place: 2, teamId: 'b' },
    ]);

    const places = [{ place: 5, teamId: 'e', source: 'PLACEMENT', matchId: 'p' }];

    const custom = state({
      // SAFETY: only the custom places list is read by decidedPlaces.
      custom: { places } as TournamentState['custom'],
    });

    expect(decidedPlaces(custom)).toEqual([{ place: 5, teamId: 'e' }]);
  });

  it('offers a place-deciding game to both fields, even when both teams have one home field', () => {
    const final = match({
      id: 'final',
      state: 'READY',
      round: 2,
      position: 0,
      bracket: 'final',
      roundName: 'Final',
      participantAId: 'a',
      participantBId: 'b',
    });

    const event = state({
      fields: {
        '1': { id: '1', name: 'Field 1', matchId: null, controlledBy: null, controlledSince: null },
        '2': { id: '2', name: 'Field 2', matchId: null, controlledBy: null, controlledSince: null },
      },
      participants: {
        a: {
          id: 'a',
          name: 'A',
          team: null,
          logo: null,
          seed: null,
          checkedIn: true,
          createdAt: 0,
          fieldId: '1',
          players: null,
        },
        b: {
          id: 'b',
          name: 'B',
          team: null,
          logo: null,
          seed: null,
          checkedIn: true,
          createdAt: 0,
          fieldId: '1',
          players: null,
        },
      },
      matches: { final },
      matchOrder: ['final'],
    });

    expect(homeFieldOf(event, final)).toBe('1');
    expect(fieldQueue(event, '1').map((row) => row.id)).not.toContain('final');
    expect(sharedQueue(event).map((row) => row.id)).toContain('final');
  });
});
