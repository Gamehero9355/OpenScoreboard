/**
 * Results and statistics, computed from the live bracket. Pure functions over
 * the tournament state so the same numbers appear in the UI, the CSV export and
 * the printable report.
 */
import type { Match, Participant, StandingRow, StandingStatus, TournamentState } from './types';
import { decidingMatch, isRealMatch } from './matchUtils';

export interface ParticipantStats {
  participantId: string;
  name: string;
  team: string | null;
  seed: number | null;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifference: number;
  winRate: number;
  /** Round number (1-based) in which the participant stopped winning. */
  eliminatedInRound: number | null;
  eliminatedInRoundName: string | null;
  place: number | null;
}

/** One saved row of a group table, with the team name resolved at capture time. */
export interface GroupStatRow {
  teamId: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  rank: number;
  status: StandingStatus;
  note: string | null;
}

/** One saved group table (Radball or custom tournament). */
export interface GroupStats {
  groupId: string;
  groupName: string;
  phaseName: string | null;
  rows: GroupStatRow[];
}

/** A finishing place captured with the results, so a Finished card can show it later. */
export interface FinalPlace {
  place: number;
  participantId: string;
  name: string;
}

export interface TournamentResults {
  tournamentName: string;
  status: string;
  champion: Participant | null;
  runnerUp: Participant | null;
  thirdPlace: Participant | null;
  finishedMatches: number;
  totalMatches: number;
  totalPoints: number;
  rows: ParticipantStats[];
  /** Group tables as they stood when the snapshot was taken. Absent when the format has no groups. */
  groups?: GroupStats[];
  /** The custom tournament's placement-game ranking. Absent for other formats. */
  finalPlaces?: FinalPlace[];
  generatedAt: number;
}

function emptyStats(participant: Participant): ParticipantStats {
  return {
    participantId: participant.id,
    name: participant.name,
    team: participant.team,
    seed: participant.seed,
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    pointDifference: 0,
    winRate: 0,
    eliminatedInRound: null,
    eliminatedInRoundName: null,
    place: null,
  };
}

export function eliminatedRound(state: TournamentState, participantId: string): Match | null {
  let worst: Match | null = null;

  for (const match of Object.values(state.matches)) {
    if (match.state !== 'FINISHED') continue;

    if (match.loserId !== participantId) continue;

    if (!isRealMatch(match)) continue;

    if (!worst || match.round > worst.round) worst = match;
  }

  return worst;
}

/**
 * The match that decides the tournament.
 *
 * Delegates to the engine's rule in `matchUtils` rather than restating it. The
 * two used to differ: this one looked for a `FINISHED` reset and so pointed at
 * the grand final while a generated-but-unplayed reset was waiting -- a report
 * naming a champion the tournament itself refused to crown. One implementation
 * means that class of disagreement cannot come back.
 */
export { decidingMatch };

/** Copy one stored group table into the saveable shape, resolving team names once. */
function collectGroupRows(state: TournamentState, rows: StandingRow[] | undefined): GroupStatRow[] {
  return (rows ?? []).map((row) => ({
    ...row,
    name: state.participants[row.teamId]?.name ?? row.teamId,
  }));
}

/**
 * The group tables of the loaded tournament, in their published order.
 *
 * Radball and custom tournaments keep their ranked tables on the state
 * (`radball.tables`, `custom.tables`), so the snapshot reads them straight from
 * there instead of recomputing points from the fixtures.
 */
function collectGroupStats(state: TournamentState): GroupStats[] {
  const out: GroupStats[] = [];
  const radball = state.radball;

  if (radball) {
    for (const groupId of radball.groupOrder) {
      const group = radball.groups[groupId];

      if (!group) continue;
      const rows = collectGroupRows(state, radball.tables[groupId]);

      if (rows.length === 0) continue;
      out.push({
        groupId,
        groupName: group.name,
        phaseName: radball.phases[group.phaseId]?.name ?? null,
        rows,
      });
    }
  }

  const custom = state.custom;

  if (custom) {
    for (const groupId of custom.groupOrder) {
      const group = custom.groups[groupId];

      if (!group) continue;
      const rows = collectGroupRows(state, custom.tables[groupId]);

      if (rows.length === 0) continue;
      out.push({ groupId, groupName: group.name, phaseName: null, rows });
    }
  }

  return out;
}

export function computeResults(state: TournamentState): TournamentResults {
  const rows = new Map<string, ParticipantStats>();

  for (const id of state.participantOrder) {
    const participant = state.participants[id];

    if (participant) rows.set(id, emptyStats(participant));
  }

  let finished = 0;
  let total = 0;
  let totalPoints = 0;

  for (const match of Object.values(state.matches)) {
    if (match.isThirdPlace && !isRealMatch(match)) continue;
    total += 1;

    if (match.state !== 'FINISHED') continue;

    if (!isRealMatch(match)) continue;
    finished += 1;
    totalPoints += match.scoreA + match.scoreB;

    const a = match.participantAId ? rows.get(match.participantAId) : null;
    const b = match.participantBId ? rows.get(match.participantBId) : null;

    if (match.loserId === null) {
      if (a) {
        a.played += 1;
        a.draws += 1;
        a.pointsFor += match.scoreA;
        a.pointsAgainst += match.scoreB;
      }

      if (b) {
        b.played += 1;
        b.draws += 1;
        b.pointsFor += match.scoreB;
        b.pointsAgainst += match.scoreA;
      }

      continue;
    }

    if (a) {
      a.played += 1;
      a.pointsFor += match.scoreA;
      a.pointsAgainst += match.scoreB;

      if (match.winnerId === a.participantId) a.wins += 1;
      else a.losses += 1;
    }

    if (b) {
      b.played += 1;
      b.pointsFor += match.scoreB;
      b.pointsAgainst += match.scoreA;

      if (match.winnerId === b.participantId) b.wins += 1;
      else b.losses += 1;
    }
  }

  for (const stats of rows.values()) {
    stats.pointDifference = stats.pointsFor - stats.pointsAgainst;
    stats.winRate = stats.played === 0 ? 0 : Math.round((stats.wins / stats.played) * 1000) / 10;
    const eliminated = eliminatedRound(state, stats.participantId);

    if (eliminated) {
      stats.eliminatedInRound = eliminated.round + 1;
      stats.eliminatedInRoundName = eliminated.roundName;
    }
  }

  const final = decidingMatch(state);
  const championId = state.tournament?.championId ?? (final?.state === 'FINISHED' ? final.winnerId : null);
  const runnerUpId = championId && final ? (final.winnerId === championId ? final.loserId : null) : null;
  const thirdMatch = Object.values(state.matches).find((m) => m.isThirdPlace && m.state === 'FINISHED');
  let thirdId = thirdMatch?.winnerId ?? null;

  if (!thirdId && state.tournament?.format === 'double-elimination') {
    const lbFinal = Object.values(state.matches)
      .filter((m) => m.bracket === 'losers')
      .sort((a, b) => b.round - a.round)[0];

    if (lbFinal?.state === 'FINISHED') thirdId = lbFinal.loserId;
  }

  if (championId && rows.has(championId)) rows.get(championId)!.place = 1;

  if (runnerUpId && rows.has(runnerUpId)) rows.get(runnerUpId)!.place = 2;

  if (thirdId && rows.has(thirdId)) rows.get(thirdId)!.place = 3;

  // A custom tournament decides its places in placement games, not in a
  // knockout decider. Its ranking is the authoritative answer for its rows too:
  // without it the table numbers teams by wins and name, which contradicts the
  // final places the hall just watched being played off.
  let finalPlaces: FinalPlace[] | undefined;

  if (state.custom) {
    finalPlaces = [];

    for (const entry of state.custom.places) {
      const teamId = entry.teamId;

      if (!teamId || !Number.isInteger(entry.place) || entry.place < 1) continue;
      finalPlaces.push({
        place: entry.place,
        participantId: teamId,
        name: state.participants[teamId]?.name ?? '',
      });
    }

    finalPlaces.sort((a, b) => a.place - b.place);

    for (const entry of finalPlaces) {
      const row = rows.get(entry.participantId);

      if (row) row.place = entry.place;
    }
  }

  const ordered = [...rows.values()].sort((a, b) => {
    const placeA = a.place ?? Number.MAX_SAFE_INTEGER;
    const placeB = b.place ?? Number.MAX_SAFE_INTEGER;

    if (placeA !== placeB) return placeA - placeB;
    const roundA = a.eliminatedInRound ?? Number.MAX_SAFE_INTEGER;
    const roundB = b.eliminatedInRound ?? Number.MAX_SAFE_INTEGER;

    if (roundA !== roundB) return roundB - roundA;

    if (b.wins !== a.wins) return b.wins - a.wins;

    if (b.pointDifference !== a.pointDifference) return b.pointDifference - a.pointDifference;

    return a.name.localeCompare(b.name);
  });

  // Champion, runner-up and third place are assigned above, but a running
  // tournament (or a format without a third-place match) may not have decided
  // any of them yet. Starting at a hard-coded 4 then numbered the first
  // remaining row "4" on a board where nobody had even won. Fill the first
  // free places instead: the table always reads 1..n, and a decided medal
  // keeps its proper rank.
  const usedPlaces = new Set<number>();

  for (const stats of ordered) {
    if (stats.place !== null) usedPlaces.add(stats.place);
  }

  let nextPlace = 1;

  for (const stats of ordered) {
    if (stats.place === null) {
      while (usedPlaces.has(nextPlace)) nextPlace += 1;
      stats.place = nextPlace;
      usedPlaces.add(nextPlace);
      nextPlace += 1;
    }
  }

  const results: TournamentResults = {
    tournamentName: state.tournament?.name ?? state.settings.tournamentName,
    status: state.tournament?.status ?? 'DRAFT',
    champion: championId ? (state.participants[championId] ?? null) : null,
    runnerUp: runnerUpId ? (state.participants[runnerUpId] ?? null) : null,
    thirdPlace: thirdId ? (state.participants[thirdId] ?? null) : null,
    finishedMatches: finished,
    totalMatches: total,
    totalPoints,
    rows: ordered,
    generatedAt: Date.now(),
  };

  if (finalPlaces) results.finalPlaces = finalPlaces;

  const groups = collectGroupStats(state);

  if (groups.length > 0) results.groups = groups;

  return results;
}
