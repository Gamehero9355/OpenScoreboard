/**
 * The places a fixture hands out.
 *
 * The engine stores these answers in format-specific places: Radball's final
 * structure, a custom game's `places` pair, or the knockout flags on a final.
 * This helper only reads them -- it never derives a ranking, so a queue badge
 * can never disagree with the place the result sheet will print.
 */
import type { Match, TournamentState } from './types';
import { radball10FinalStructure, radball10GroupSizeOf } from './radball10Structure';

export type PlacePair = [number, number];

/** A final place that has actually been handed out, with the team that took it. */
export interface DecidedPlace {
  place: number;
  teamId: string;
}

/**
 * The places that are settled already, for the desk's places panel.
 *
 * Radball and custom tournaments record the pair on each ranking row; a
 * knockout only settles 1/2 through the final and 3/4 through the bronze
 * match. Earlier rounds and unfinished events hand out no final place.
 */
export function decidedPlaces(state: TournamentState): DecidedPlace[] {
  const ranked = state.radball?.ten?.ranking ?? state.custom?.places ?? [];

  if (ranked.length > 0) {
    const settled: DecidedPlace[] = [];

    for (const entry of ranked) {
      if (entry.teamId) settled.push({ place: entry.place, teamId: entry.teamId });
    }

    return settled.sort((a, b) => a.place - b.place);
  }

  const settled = (matching: (match: Match) => boolean) =>
    Object.values(state.matches ?? {}).find((match) => match.state === 'FINISHED' && matching(match));

  const places: DecidedPlace[] = [];
  const final = settled((match) => match.isGrandFinal || match.bracket === 'final' || match.roundName === 'Final');

  if (final?.winnerId && final.loserId) {
    places.push({ place: 1, teamId: final.winnerId }, { place: 2, teamId: final.loserId });
  }

  const third = settled((match) => match.isThirdPlace && match.bracket === 'third-place');

  if (third?.winnerId && third.loserId) {
    places.push({ place: 3, teamId: third.winnerId }, { place: 4, teamId: third.loserId });
  }

  return places.sort((a, b) => a.place - b.place);
}

export function placesDecidedBy(state: TournamentState, match: Match): PlacePair | null {
  // A custom placement game carries its pair from the moment it is authored;
  // `state.custom.places` only fills in once the game has been played.
  if (match.custom?.places) return [match.custom.places[0], match.custom.places[1]];

  if (match.radball) {
    const ranked = state.radball?.ten?.ranking?.filter((entry) => entry.matchId === match.id) ?? [];

    if (ranked.length > 0) {
      const places = ranked.map((entry) => entry.place).sort((a, b) => a - b);

      return [places[0] ?? 0, places[places.length - 1] ?? 0];
    }

    const key = match.radball.finalKey;

    if (key) {
      const entry = radball10FinalStructure(radball10GroupSizeOf(state)).find((row) => row.key === key);

      if (entry?.places) return [entry.places[0], entry.places[1]];
    }

    // Radball group games and qualifiers decide no final place.
    return null;
  }

  // `isThirdPlace` is also set on Radball placement games, which is why the
  // Radball branch above comes first. In a knockout it means 3rd/4th.
  if (match.isThirdPlace && match.bracket === 'third-place') return [3, 4];

  if (
    match.isGrandFinal ||
    match.bracket === 'final' ||
    match.bracket === 'reset' ||
    match.roundName === 'Final'
  ) {
    return [1, 2];
  }

  return null;
}
