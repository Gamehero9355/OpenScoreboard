/**
 * Custom-tournament engine: the host builds any number of groups, fills round 1
 * with the group games, and authors any number of further rounds whose games
 * name a *group place* ("1st from Group A") or an *earlier outcome*
 * ("winner of game 4") instead of a team.
 *
 *   groups -> group games -> tables -> published rankings -> authored rounds -> places
 *
 * The whole structure arrives with `tournament.create` and is stored, not
 * derived -- but unlike the manual schedule the games store references, so the
 * engine can fill the later rounds in as results arrive. A corrected group
 * result re-publishes the ranking, and every round game waiting on it re-derives
 * itself on the next `resolveBracket`; there is no bracket copy to keep in sync.
 *
 * Completion is the host's call (`tournament.complete`), like the manual
 * schedule: the "last match" of an authored structure means nothing on its own.
 * A placement game that awards place 1 does crown the champion, because that is
 * exactly what the host asked it to decide.
 */
import type {
  CustomGroup,
  CustomPlace,
  CustomTieBreak,
  CustomTournamentState,
  Match,
  StandingRow,
  TournamentState,
} from '../../shared/types';
import { isNumber, isRecord, isString, type JsonValue } from '../../shared/types';
import type { CustomCreateInput, CustomSlotInput } from '../../shared/commands';
import {
  canRecordOvertime,
  compareCustomFallback,
  compareCustomRows,
  customGroupComplete,
  customOvertimeSeconds,
  hasCustomTieBreak,
  needsCustomShootout,
  pendingCustomTies,
} from '../../shared/customTies';
import { EngineError } from '../util/errors';
import { applyGroupOrder, isValidGroupOrder } from '../../shared/standingOrder';
import { updateScore } from './scoring';
import { resolveBracket } from './resolve';
import {
  clearBreak,
  createTimerState,
  type Ctx,
  type Mutation,
  notify,
  participantName,
  pushEvent,
  startTimer,
  stopTimer,
  touchMatch,
} from './state';

/**
 * Group games form round 1 -- deliberately *not* round 0. Round 0 is the
 * bracket's opening round, and the section-of-the-draw ownership rule in
 * `homeFieldOf` counts it: custom games living there would be sliced into
 * per-field blocks nobody asked for. From round 1 on there is no opening round,
 * and unowned custom games fall through to "either field" instead.
 */
const GROUP_STAGE_ROUND = 1;

const GROUP_STAGE_LABEL = 'Group stage';

/** Table points, the same convention as the Radball group tables (3/1/0). */
const WIN_POINTS = 3;

const DRAW_POINTS = 1;

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

/**
 * Build the stored structure: groups, group games (round 1, locked to their
 * two teams) and the authored rounds (unlocked, so their reference slots keep
 * re-deriving). Everything is validated at the command layer; the checks here
 * are the engine's own last line against a malformed create payload.
 */
export function createCustomTournament(
  state: TournamentState,
  input: CustomCreateInput,
  ctx: Ctx,
  mut: Mutation,
): void {
  const tournament = state.tournament;

  if (!tournament) throw new EngineError('INVALID_STATE', 'No tournament to build the custom structure into.');

  if (state.participantOrder.length < 2) {
    throw new EngineError('BAD_REQUEST', 'A custom tournament needs at least 2 participants.');
  }

  const groups: Record<string, CustomGroup> = {};
  const groupOrder: string[] = [];
  /** Roster index -> group id, for resolving the group games. */
  const groupOfTeam = new Map<string, string>();

  input.groups.forEach((raw, index) => {
    const id = `${tournament.id}:cgroup:${index}`;
    const teamIds: string[] = [];

    for (const teamIndex of raw.teamIndexes) {
      const teamId = state.participantOrder[teamIndex];

      if (!teamId || !state.participants[teamId]) {
        throw new EngineError('BAD_REQUEST', `Group "${raw.name}" references an unknown participant.`);
      }

      teamIds.push(teamId);
      groupOfTeam.set(teamId, id);
    }

    const fieldId = raw.fieldId ?? null;

    if (fieldId && !state.fields[fieldId]) {
      throw new EngineError('BAD_REQUEST', `Group "${raw.name}" is pinned to playing field ${fieldId}, which does not exist.`);
    }

    groups[id] = { id, name: raw.name, teamIds, fieldId };
    groupOrder.push(id);
  });

  const matchIds: string[] = [];
  const created: Match[] = [];
  /** Games already created per group, so each group's fixtures keep their order. */
  const positionInGroup = new Map<string, number>();
  let flatIndex = 0;

  /**
   * Map an authored slot onto the stored `SlotSource` vocabulary. The
   * participant and group references resolve against structures built moments
   * ago; an outcome reference resolves against the match ids already handed
   * out, which is why outcome slots may only point at earlier games (the
   * command validator enforces the same rule).
   */
  const slotSourceOf = (slot: CustomSlotInput): Match['slotA'] => {
    if (slot.kind === 'participant') {
      const participantId = state.participantOrder[slot.index];

      if (!participantId) throw new EngineError('BAD_REQUEST', 'A game references an unknown participant.');

      return { kind: 'participant', participantId };
    }

    if (slot.kind === 'group-rank') {
      const groupId = groupOrder[slot.groupIndex];

      if (!groupId) throw new EngineError('BAD_REQUEST', 'A game references an unknown group.');

      return { kind: 'group-rank', groupId, rank: slot.rank };
    }

    const feederId = matchIds[slot.game];

    if (!feederId) {
      throw new EngineError('BAD_REQUEST', 'A game references the outcome of a game that does not exist.');
    }

    return slot.kind === 'winner-of' ? { kind: 'winner-of', matchId: feederId } : { kind: 'loser-of', matchId: feederId };
  };

  const makeMatch = (
    round: number,
    roundName: string,
    position: number,
    slotA: CustomSlotInput,
    slotB: CustomSlotInput,
    groupId: string | null,
    places: [number, number] | null,
  ): Match => ({
    id: `${tournament.id}:cm:${flatIndex}`,
    tournamentId: tournament.id,
    round,
    roundName,
    position,
    bracketSlot: position,
    bracket: 'winners',
    isThirdPlace: false,
    isGrandFinal: false,
    slotA: slotSourceOf(slotA),
    slotB: slotSourceOf(slotB),
    participantAId: slotA.kind === 'participant' ? (state.participantOrder[slotA.index] ?? null) : null,
    participantBId: slotB.kind === 'participant' ? (state.participantOrder[slotB.index] ?? null) : null,
    scoreA: 0,
    scoreB: 0,
    state: 'WAITING',
    fieldId: null,
    winnerId: null,
    loserId: null,
    startedAt: null,
    finishedAt: null,
    halftimeScore: null,
    overtime: null,
    shootoutDecision: null,
    sideChange: input.sideChange === true,
    sidesSwapped: false,
    timer: createTimerState(state.settings.timerMode, state.settings.defaultMatchDurationSec),
    nextWinMatchId: null,
    nextWinSlot: null,
    nextLoseMatchId: null,
    nextLoseSlot: null,
    history: [],
    redoStack: [],
    // Group games are fixed pairings -- the same pin the manual schedule uses.
    // Round games stay unlocked so their slots keep re-deriving.
    locked: groupId !== null,
    note: null,
    radball: null,
    custom: {
      groupId,
      places,
      sideChange: input.sideChange === true,
      sidesSwapped: false,
    },
  });

  const addMatch = (match: Match): void => {
    created.push(match);
    matchIds.push(match.id);
    flatIndex += 1;
  };

  /**
   * Write the feeder wiring that mirrors a `winner-of` / `loser-of` slot: the
   * feeder match learns where its winner (or loser) travels. Slot resolution
   * alone would fill the consumer, but the downstream guards and the bracket
   * UI read the wiring, so it is kept in step with the slots exactly as the
   * bracket generator does.
   */
  const wireFeeder = (feederIndex: number, consumerId: string, slot: 'A' | 'B', kind: 'winner-of' | 'loser-of'): void => {
    const feeder = created[feederIndex];

    if (!feeder) return;

    if (kind === 'winner-of') {
      feeder.nextWinMatchId = consumerId;
      feeder.nextWinSlot = slot;
    } else {
      feeder.nextLoseMatchId = consumerId;
      feeder.nextLoseSlot = slot;
    }

    touchMatch(mut, feeder.id);
  };

  // Round 1: the group games, in the order the wizard authored them.
  for (const fixture of input.groupGames) {
    const a = state.participantOrder[fixture.a];
    const b = state.participantOrder[fixture.b];

    if (!a || !b || !state.participants[a] || !state.participants[b]) {
      throw new EngineError('BAD_REQUEST', 'A group game references an unknown participant.');
    }

    if (a === b) throw new EngineError('BAD_REQUEST', 'A team cannot be scheduled against itself.');

    const groupId = groupOfTeam.get(a);

    if (!groupId || groupOfTeam.get(b) !== groupId) {
      throw new EngineError('BAD_REQUEST', 'A group game must be between two teams of the same group.');
    }

    const position = positionInGroup.get(groupId) ?? 0;

    positionInGroup.set(groupId, position + 1);
    addMatch(
      makeMatch(
        GROUP_STAGE_ROUND,
        GROUP_STAGE_LABEL,
        position,
        { kind: 'participant', index: fixture.a },
        { kind: 'participant', index: fixture.b },
        groupId,
        null,
      ),
    );
  }

  // The later rounds. `winner-of` / `loser-of` references point *backwards* in
  // the flat order, so the feeder match already exists when its consumer is
  // built and the next-win / next-lose wiring can be written immediately.
  input.rounds.forEach((round, roundIndex) => {
    round.games.forEach((game, position) => {
      const places: [number, number] | null =
        game.winnerPlace !== undefined && game.loserPlace !== undefined
          ? [game.winnerPlace, game.loserPlace]
          : null;

      const match = makeMatch(roundIndex + 2, round.name, position, game.a, game.b, null, places);

      if (game.a.kind === 'winner-of' || game.a.kind === 'loser-of') {
        wireFeeder(game.a.game, match.id, 'A', game.a.kind);
      }

      if (game.b.kind === 'winner-of' || game.b.kind === 'loser-of') {
        wireFeeder(game.b.game, match.id, 'B', game.b.kind);
      }

      addMatch(match);
    });
  });

  for (const match of created) {
    state.matches[match.id] = match;
    mut.matches.add(match.id);
    touchMatch(mut, match.id);
  }

  state.matchOrder = matchIds;
  mut.matchOrder = [...state.matchOrder];

  state.custom = {
    groups,
    groupOrder,
    tables: {},
    rankings: {},
    places: [],
    issues: [],
    tieBreaks: [],
    manualOrders: {},
  };
  mut.custom = true;

  tournament.rounds = created.reduce((max, match) => Math.max(max, match.round + 1), 0);
  tournament.status = 'RUNNING';
  tournament.startedAt = tournament.startedAt ?? ctx.now;
  tournament.completedAt = null;
  tournament.championId = null;
  mut.tournament = true;

  resolveBracket(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);

  // A group pinned to a field opens its first game on that field, the way the
  // 10-team format pins Group A to Field 1: one game sits on the field, the
  // rest of the group's fixtures queue for it. A pin that cannot be honoured
  // (field taken, or a team already booked elsewhere) falls back to the queue
  // instead of double-booking anything.
  const pinnedFields = new Set<string>();
  const pinnedTeams = new Set<string>();

  for (const match of created) {
    const groupId = match.custom?.groupId;

    if (!groupId) continue;

    const fieldId = groups[groupId]?.fieldId ?? null;

    if (!fieldId) continue;

    const field = state.fields[fieldId];
    const teams = [match.participantAId, match.participantBId].filter((id): id is string => Boolean(id));

    if (!field || pinnedFields.has(fieldId) || field.matchId || teams.some((team) => pinnedTeams.has(team))) continue;

    match.fieldId = fieldId;
    match.state = 'READY';
    field.matchId = match.id;
    mut.fields.add(fieldId);
    pinnedFields.add(fieldId);

    for (const team of teams) pinnedTeams.add(team);
    touchMatch(mut, match.id);
    pushEvent(
      mut,
      'MATCH_ASSIGNED',
      { key: 'event.matchAssigned', params: { round: match.roundName, field: field.name } },
      { fieldId, matchId: match.id },
    );
  }

  pushEvent(mut, 'SCHEDULE_CREATED', {
    key: 'event.customScheduleCreated',
    params: { n: created.length, groups: groupOrder.length },
  });
}

/* ------------------------------------------------------------------ */
/* Tables and rankings                                                 */
/* ------------------------------------------------------------------ */

/**
 * The official table of one group, derived exclusively from finalized group
 * games (3/1/0). The shape mirrors `computeGroupTable` in the Radball engine;
 * the scan reads `match.custom` instead of `match.radball`.
 */
export function computeCustomGroupTable(state: TournamentState, groupId: string): StandingRow[] {
  const custom = state.custom;
  const group = custom?.groups[groupId];

  if (!custom || !group) return [];

  const rows = new Map<string, StandingRow>();

  for (const teamId of group.teamIds) {
    rows.set(teamId, {
      teamId,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      points: 0,
      rank: 0,
      status: 'open',
      note: null,
    });
  }

  for (const match of Object.values(state.matches)) {
    const meta = match.custom;

    if (!meta || meta.groupId !== groupId) continue;

    if (match.state !== 'FINISHED') continue;
    const a = match.participantAId;
    const b = match.participantBId;
    const rowA = a ? rows.get(a) : undefined;
    const rowB = b ? rows.get(b) : undefined;

    if (!rowA || !rowB) continue;
    rowA.played += 1;
    rowB.played += 1;
    rowA.goalsFor += match.scoreA;
    rowA.goalsAgainst += match.scoreB;
    rowB.goalsFor += match.scoreB;
    rowB.goalsAgainst += match.scoreA;

    if (match.scoreA > match.scoreB) {
      rowA.won += 1;
      rowB.lost += 1;
      rowA.points += WIN_POINTS;
    } else if (match.scoreA < match.scoreB) {
      rowB.won += 1;
      rowA.lost += 1;
      rowB.points += WIN_POINTS;
    } else {
      rowA.drawn += 1;
      rowB.drawn += 1;
      rowA.points += DRAW_POINTS;
      rowB.points += DRAW_POINTS;
    }
  }

  for (const row of rows.values()) row.goalDiff = row.goalsFor - row.goalsAgainst;

  const all = [...rows.values()];
  const manual = custom.manualOrders?.[groupId];

  // A host-set order is the ranking. It also settles any tie the admin chose
  // to order by hand, so no row is marked as waiting for a shootout.
  if (isValidGroupOrder(group.teamIds, manual)) {
    const sorted = applyGroupOrder(all, manual);

    sorted.forEach((row, index) => {
      row.rank = index + 1;
    });

    return sorted;
  }

  // Only the pairs the host still has to settle are flagged in the table, and
  // those are the adjacent level pairs in fallback order (the same list
  // `pendingCustomTies` asks for). In a three-way tie the two adjacent
  // shootouts settle the order by net wins; the outer pair has no game of its
  // own, so a missing direct answer must not keep its rows marked as tied.
  const played = all.filter((row) => row.played > 0).sort((a, b) => compareCustomFallback(state, a, b));
  const pending = new Set<string>();

  for (let index = 0; index + 1 < played.length; index += 1) {
    const a = played[index];
    const b = played[index + 1];

    if (!a || !b || !needsCustomShootout(a, b)) continue;

    if (hasCustomTieBreak(state, groupId, a.teamId, b.teamId)) continue;

    pending.add(a.teamId);
    pending.add(b.teamId);
  }

  for (const row of all) {
    if (pending.has(row.teamId)) row.status = 'tied';
  }

  const sorted = all.sort((a, b) => compareCustomRows(state, a, b));
  sorted.forEach((row, index) => {
    row.rank = index + 1;
  });

  return sorted;
}

/* ------------------------------------------------------------------ */
/* Recalculation                                                       */
/* ------------------------------------------------------------------ */

/**
 * Re-derive the stored tables and published rankings of a custom tournament
 * from the matches, without events or notifications. Runs when a saved
 * snapshot is loaded (and after a backup restore): the numbers and the tied
 * flags are derived state, so a snapshot written by an older version must not
 * keep a settled tie marked as *Decision match required* forever.
 */
export function refreshCustomStandings(state: TournamentState): void {
  const tournament = state.tournament;
  const custom = state.custom;

  if (!tournament || tournament.format !== 'custom-tournament' || !custom) return;

  for (const groupId of custom.groupOrder) {
    custom.tables[groupId] = computeCustomGroupTable(state, groupId);
  }

  const openTies = pendingCustomTies(state);

  for (const groupId of custom.groupOrder) {
    const order = (custom.tables[groupId] ?? []).map((row) => row.teamId);

    if (customGroupComplete(state, groupId) && !openTies.some((tie) => tie.groupId === groupId) && order.length > 0) {
      custom.rankings[groupId] = order;
    } else {
      delete custom.rankings[groupId];
    }
  }
}

/**
 * The one recalculation pass, run after every result, correction, removal and
 * creation: recompute the tables, publish each completed group's ranking,
 * re-derive the round games that wait on those references, and re-assign the
 * final places from the finished placement games.
 */
export function recalculateCustomTournament(state: TournamentState, ctx: Ctx, mut: Mutation): void {
  const tournament = state.tournament;
  const custom = state.custom;

  if (!tournament || tournament.format !== 'custom-tournament' || !custom) return;

  let changed = false;
  let anyPlayed = false;

  // 1. Tables. Written only into `custom`, never copied into the matches.
  for (const groupId of custom.groupOrder) {
    const rows = computeCustomGroupTable(state, groupId);

    if (!tablesEqual(rows, custom.tables[groupId] ?? [])) {
      custom.tables[groupId] = rows;
      changed = true;
    }

    if (!anyPlayed && rows.some((row) => row.played > 0)) anyPlayed = true;
  }

  // 2. Rankings. A group's ranking exists exactly while its games are all
  // decided *and* every level pair is settled: correcting a result re-orders
  // it, a pending 4-metre shootout withholds it, and a reset withdraws it.
  // A withheld ranking keeps every round game that reads `group-rank` waiting
  // instead of letting the host play the wrong side of an undecided tie.
  const openTies = pendingCustomTies(state);

  for (const groupId of custom.groupOrder) {
    const group = custom.groups[groupId];

    if (!group) continue;

    if (customGroupComplete(state, groupId) && !openTies.some((tie) => tie.groupId === groupId)) {
      const order = (custom.tables[groupId] ?? []).map((row) => row.teamId);
      const published = custom.rankings[groupId];

      if (!published || JSON.stringify(published) !== JSON.stringify(order)) {
        if (!published && order.length > 0) {
          pushEvent(mut, 'STANDINGS_UPDATED', {
            key: 'event.customGroupRanked',
            params: { group: group.name },
          });
        }

        custom.rankings[groupId] = order;
        changed = true;
      }
    } else if (custom.rankings[groupId]) {
      delete custom.rankings[groupId];
      changed = true;
    }
  }

  // 3. The published rankings may have just filled (or emptied) group-rank
  // slots, so the dependency chain is walked again before the places are read.
  if (changed) resolveBracket(state, ctx, mut);

  // 4. Final places, recomputed from the finished placement games.
  if (recalculatePlaces(state, custom, mut)) changed = true;

  if (changed) {
    mut.custom = true;
    mut.urgency = 'immediate';

    if (anyPlayed) pushEvent(mut, 'STANDINGS_UPDATED', { key: 'event.standingsRecalculated' });
  }

  void ctx;
}

function tablesEqual(a: StandingRow[], b: StandingRow[]): boolean {
  if (a.length !== b.length) return false;

  return a.every((row, index) => {
    const other = b[index];

    return (
      other !== undefined &&
      row.teamId === other.teamId &&
      row.played === other.played &&
      row.won === other.won &&
      row.drawn === other.drawn &&
      row.lost === other.lost &&
      row.goalsFor === other.goalsFor &&
      row.goalsAgainst === other.goalsAgainst &&
      row.points === other.points &&
      // The tied flag can clear while the order and numbers stay the same, so
      // it has to be compared too or the stored table keeps asking for a
      // shootout that was already played.
      row.rank === other.rank &&
      row.status === other.status &&
      (row.note ?? '') === (other.note ?? '')
    );
  });
}

/**
 * Rebuild `custom.places` from the placement games. A place stores the match
 * that decided it, so the list is an assignment the engine recomputes -- never
 * a frozen copy that a corrected result could make lie.
 */
function recalculatePlaces(state: TournamentState, custom: CustomTournamentState, mut: Mutation): boolean {
  const tournament = state.tournament;
  const assigned = new Map<number, CustomPlace>();
  const issues: string[] = [];

  for (const match of Object.values(state.matches)) {
    const places = match.custom?.places;

    if (!places || match.state !== 'FINISHED') continue;

    const [winnerPlace, loserPlace] = places;
    const label = `${match.roundName} #${match.position + 1}`;

    if (match.winnerId) {
      assigned.set(winnerPlace, {
        place: winnerPlace,
        teamId: match.winnerId,
        source: `winner of ${label}`,
        matchId: match.id,
      });
    } else {
      issues.push(`${label} ended without a winner, so place ${winnerPlace} is undecided.`);
    }

    if (match.loserId) {
      assigned.set(loserPlace, {
        place: loserPlace,
        teamId: match.loserId,
        source: `loser of ${label}`,
        matchId: match.id,
      });
    } else {
      issues.push(`${label} ended without a loser, so place ${loserPlace} is undecided.`);
    }
  }

  const next = [...assigned.values()].sort((a, b) => a.place - b.place);
  const placesChanged = JSON.stringify(next) !== JSON.stringify(custom.places);
  const issuesChanged = JSON.stringify(issues) !== JSON.stringify(custom.issues);

  if (!placesChanged && !issuesChanged) return false;

  // Announce only the places whose team actually changed, so a correction in
  // one game does not re-announce every placement.
  const previous = new Map(custom.places.map((entry) => [entry.place, entry]));

  for (const entry of next) {
    const before = previous.get(entry.place);

    if (before && before.teamId === entry.teamId) continue;

    pushEvent(
      mut,
      'BRACKET_UPDATED',
      {
        key: 'event.customPlaceDecided',
        params: { team: participantName(state, entry.teamId), n: entry.place },
      },
      { matchId: entry.matchId, data: { place: entry.place, teamId: entry.teamId } },
    );
  }

  custom.places = next;
  custom.issues = issues;

  // A placement game that awards place 1 is the final by definition: its
  // winner is the champion the results page is waiting for.
  if (tournament) {
    const champion = next.find((entry) => entry.place === 1);
    const championId = champion?.teamId ?? null;

    if (tournament.championId !== championId) {
      tournament.championId = championId;
      mut.tournament = true;

      if (championId) {
        pushEvent(mut, 'TOURNAMENT_UPDATED', {
          key: 'event.customChampion',
          params: { team: participantName(state, championId) },
        });
        notify(mut, 'info', {
          key: 'notify.customChampion',
          params: { team: participantName(state, championId) },
        });
      }
    }
  }

  return true;
}

/* ------------------------------------------------------------------ */
/* Structural edits                                                    */
/* ------------------------------------------------------------------ */

/**
 * Remove one authored game. This is the only structural edit a running custom
 * tournament accepts -- a host who authored a game wrong can drop it before it
 * starts instead of resetting the whole event; anything more than that is a
 * reset and a fresh create, which is what "authored in the wizard" means.
 */
export function removeCustomGame(state: TournamentState, matchId: string, ctx: Ctx, mut: Mutation): void {
  const tournament = state.tournament;

  if (!tournament || tournament.format !== 'custom-tournament') {
    throw new EngineError('BAD_REQUEST', 'Games can only be removed from a custom tournament.');
  }

  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That game does not exist.');

  if (match.state !== 'WAITING' && match.state !== 'READY') {
    throw new EngineError('INVALID_STATE', 'A game that has started or finished can no longer be removed.');
  }

  // The game is nobody's feeder any more: cut the wiring so the matches it
  // would have fed do not wait on a match that no longer exists.
  for (const other of Object.values(state.matches)) {
    if (other.nextWinMatchId === matchId) {
      other.nextWinMatchId = null;
      other.nextWinSlot = null;
      touchMatch(mut, other.id);
    }

    if (other.nextLoseMatchId === matchId) {
      other.nextLoseMatchId = null;
      other.nextLoseSlot = null;
      touchMatch(mut, other.id);
    }
  }

  if (match.fieldId && state.fields[match.fieldId]?.matchId === matchId) {
    const field = state.fields[match.fieldId];

    if (field) {
      field.matchId = null;
      mut.fields.add(match.fieldId);
    }
  }

  delete state.matches[matchId];
  mut.removedMatchIds.push(matchId);
  state.matchOrder = state.matchOrder.filter((id) => id !== matchId);
  mut.matchOrder = [...state.matchOrder];

  tournament.rounds = Object.values(state.matches).reduce((max, entry) => Math.max(max, entry.round + 1), 0);
  mut.tournament = true;

  pushEvent(mut, 'MATCH_REMOVED', {
    key: 'event.customGameRemoved',
    params: { round: match.roundName },
  });

  resolveBracket(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);
  mut.urgency = 'immediate';
}

/* ------------------------------------------------------------------ */
/* Level group tables: the 4-metre shootout                            */
/* ------------------------------------------------------------------ */

export interface CustomTieBreakInput {
  groupId: string;
  winnerId: string;
  loserId: string;
}

/**
 * Record who won a 4-metre shootout in a level group. Only a pair the engine
 * still lists as open can be answered: a stale click, a corrected result or a
 * repeat of the same answer must not silently rewrite an already published
 * ranking. Recalculation republishes the ranking and re-derives every game
 * that waited on it.
 */
export function resolveCustomTieBreak(
  state: TournamentState,
  input: CustomTieBreakInput,
  ctx: Ctx,
  mut: Mutation,
): void {
  const tournament = state.tournament;
  const custom = state.custom;

  if (!tournament || tournament.format !== 'custom-tournament' || !custom) {
    throw new EngineError('BAD_REQUEST', 'A 4-metre shootout belongs to a custom tournament.');
  }

  const group = custom.groups[input.groupId];

  if (!group) throw new EngineError('NOT_FOUND', 'That group does not exist.');

  const open = pendingCustomTies(state).some(
    (tie) =>
      tie.groupId === input.groupId &&
      ((tie.aId === input.winnerId && tie.bId === input.loserId) ||
        (tie.aId === input.loserId && tie.bId === input.winnerId)),
  );

  if (!open) throw new EngineError('INVALID_STATE', 'That tie is already settled or is no longer level.');

  custom.tieBreaks.push({ groupId: input.groupId, winnerId: input.winnerId, loserId: input.loserId });

  pushEvent(mut, 'STANDINGS_UPDATED', {
    key: 'event.customTieDecided',
    params: { group: group.name, team: participantName(state, input.winnerId) },
  });
  mut.custom = true;
  mut.urgency = 'immediate';

  recalculateCustomTournament(state, ctx, mut);
}

/* ------------------------------------------------------------------ */
/* Level final-place games: Verlängerung, then shootout                */
/* ------------------------------------------------------------------ */

export interface CustomOvertimeInput {
  matchId: string;
  extraA: number;
  extraB: number;
}

/**
 * Record a Verlängerung on any level match. The extra goals are added to the
 * official score (as they would be on a scoreboard), while the regulation score
 * is kept beside them so the result sheet can report both. The host may decide
 * the match straight away or play a 4-metre shootout afterwards; neither is
 * forced. Both steps stay server-side, so a spectator or a stale link cannot
 * change a result.
 */
export function recordCustomPlacementOvertime(
  state: TournamentState,
  input: CustomOvertimeInput,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = state.matches[input.matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (!canRecordOvertime(match, ctx.now)) {
    throw new EngineError(
      'INVALID_STATE',
      'A Verlängerung can only be recorded at 0:00 after the second half of a level game.',
    );
  }

  if (
    !isNumber(input.extraA) ||
    !isNumber(input.extraB) ||
    input.extraA < 0 ||
    input.extraB < 0 ||
    !Number.isInteger(input.extraA) ||
    !Number.isInteger(input.extraB)
  ) {
    throw new EngineError('BAD_REQUEST', 'Extra-time goals must be non-negative whole numbers.');
  }

  const durationSec = customOvertimeSeconds(match, state.settings.defaultMatchDurationSec);

  match.overtime = { regulationA: match.scoreA, regulationB: match.scoreB, durationSec };

  if (input.extraA > 0) updateScore(state, match, 'A', input.extraA, ctx, mut, 'Verlängerung');

  if (input.extraB > 0) updateScore(state, match, 'B', input.extraB, ctx, mut, 'Verlängerung');

  // Extra time is one more period on the board: the clock shows the length of
  // one half and counts down from there. Whole-match elapsed keeps accumulating
  // underneath, so only the period base moves, not the match record.
  const timer = match.timer;

  stopTimer(timer, ctx.now);
  clearBreak(timer);
  timer.periodDurationSec = durationSec;
  timer.periodStartElapsedMs = timer.elapsedMs;
  timer.expired = false;
  startTimer(timer, ctx.now);

  pushEvent(
    mut,
    'SCORE_UPDATED',
    {
      key: 'event.customOvertimeRecorded',
      params: { round: match.roundName, a: input.extraA, b: input.extraB, seconds: durationSec },
    },
    { matchId: match.id, fieldId: match.fieldId },
  );
  mut.urgency = 'immediate';
}

/* ------------------------------------------------------------------ */
/* Sanitisation                                                        */
/* ------------------------------------------------------------------ */

/**
 * Structural guard for snapshots and backups. The contents are engine-written
 * and re-derived on the next recalculation, but the shapes are checked here so
 * a hand-edited or truncated file can never hand the UI a missing record where
 * it reads a table -- the same trust level the Radball competition slice gets,
 * one notch stricter because the custom slice is small enough to rebuild.
 */
export function sanitiseCustomTournament(
  input: JsonValue | CustomTournamentState | null | undefined,
): CustomTournamentState | null {
  if (!isRecord(input)) return null;

  const groups: Record<string, CustomGroup> = {};

  if (isRecord(input.groups)) {
    for (const [id, raw] of Object.entries(input.groups)) {
      if (!isRecord(raw) || !isString(raw.name) || !Array.isArray(raw.teamIds)) continue;

      const fieldId = isString(raw.fieldId) ? raw.fieldId : null;

      groups[id] = { id, name: raw.name, teamIds: raw.teamIds.filter(isString), fieldId };
    }
  }

  const tables: Record<string, StandingRow[]> = {};

  if (isRecord(input.tables)) {
    for (const [groupId, raw] of Object.entries(input.tables)) {
      if (!Array.isArray(raw)) continue;

      const rows: StandingRow[] = [];

      for (const rawRow of raw) {
        const row = sanitiseStandingRow(rawRow);

        if (row) rows.push(row);
      }

      tables[groupId] = rows;
    }
  }

  const rankings: Record<string, string[]> = {};

  if (isRecord(input.rankings)) {
    for (const [groupId, raw] of Object.entries(input.rankings)) {
      if (!Array.isArray(raw)) continue;

      const order = raw.filter(isString);

      if (order.length > 0) rankings[groupId] = order;
    }
  }

  const places: CustomPlace[] = Array.isArray(input.places)
    ? input.places.flatMap((raw) => {
        if (!isRecord(raw) || !isNumber(raw.place) || !Number.isFinite(raw.place)) return [];

        return [
          {
            place: raw.place,
            teamId: isString(raw.teamId) ? raw.teamId : null,
            source: isString(raw.source) ? raw.source : '',
            matchId: isString(raw.matchId) ? raw.matchId : null,
          },
        ];
      })
    : [];

  // Shootout answers are host input, unlike the rest of this slice, so their
  // shapes are checked here and a pair that is no longer level is simply kept
  // as an inert answer rather than trusted to reorder a table.
  const tieBreaks: CustomTieBreak[] = Array.isArray(input.tieBreaks)
    ? input.tieBreaks.flatMap((raw) => {
        if (!isRecord(raw)) return [];

        const groupId = isString(raw.groupId) ? raw.groupId : '';
        const winnerId = isString(raw.winnerId) ? raw.winnerId : '';
        const loserId = isString(raw.loserId) ? raw.loserId : '';

        if (!groups[groupId] || !winnerId || !loserId || winnerId === loserId) return [];

        return [{ groupId, winnerId, loserId }];
      })
    : [];

  const manualOrders: Record<string, string[]> = {};

  if (isRecord(input.manualOrders)) {
    for (const [groupId, raw] of Object.entries(input.manualOrders)) {
      const group = groups[groupId];

      if (!group || !Array.isArray(raw)) continue;
      const order = raw.filter(isString);

      if (isValidGroupOrder(group.teamIds, order)) manualOrders[groupId] = order;
    }
  }

  return {
    groups,
    groupOrder: Array.isArray(input.groupOrder) ? input.groupOrder.filter(isString) : [],
    tables,
    rankings,
    places,
    issues: Array.isArray(input.issues) ? input.issues.filter(isString) : [],
    tieBreaks,
    manualOrders,
  };
}

/** One table row, with every counter forced back to a finite number. */
function sanitiseStandingRow(raw: JsonValue): StandingRow | null {
  if (!isRecord(raw) || !isString(raw.teamId)) return null;

  // `isNumber` is the sanctioned boundary parser; anything else reads as the
  // zero it will be recomputed from on the next recalculation anyway.
  const count = (value: JsonValue | undefined): number => (isNumber(value) ? value : 0);

  return {
    teamId: raw.teamId,
    played: count(raw.played),
    won: count(raw.won),
    drawn: count(raw.drawn),
    lost: count(raw.lost),
    goalsFor: count(raw.goalsFor),
    goalsAgainst: count(raw.goalsAgainst),
    goalDiff: count(raw.goalDiff),
    points: count(raw.points),
    rank: count(raw.rank),
    // A tied flag is a derived answer too, but keeping it across a load avoids
    // a standings page that claims "all decided" until the next result arrives.
    status: raw.status === 'tied' ? 'tied' : 'open',
    note: isString(raw.note) ? raw.note.slice(0, 120) : null,
  };
}
