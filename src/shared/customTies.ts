/**
 * Level group tables in a custom tournament.
 *
 * A custom group publishes its ranking once all its games are decided. When
 * two teams finish level on points, a sporting order still has to be written
 * into that ranking: the host settles it with a 4-metre shootout. This module
 * is shared so the engine and the host screen agree on which pairs are still
 * open -- neither should invent its own definition of "tied".
 */
import type { Match, StandingRow, TournamentState } from './types';
import { periodLeftSec } from './matchUtils';
import { isValidGroupOrder } from './standingOrder';

export interface CustomTie {
  groupId: string;
  groupName: string;
  aId: string;
  bId: string;
}

/** True when every group game of this group is decided (finished or cancelled). */
export function customGroupComplete(state: TournamentState, groupId: string): boolean {
  return !Object.values(state.matches).some(
    (match) => match.custom?.groupId === groupId && match.state !== 'FINISHED' && match.state !== 'CANCELLED',
  );
}

function rosterIndexOf(state: TournamentState, teamId: string): number {
  const index = state.participantOrder.indexOf(teamId);

  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * The order the table would have without any shootout answer: points, goal
 * difference, goals scored, roster order. Ties are paired in *this* order, so
 * answering one pair cannot move the goalposts for the next one in the queue.
 */
export function compareCustomFallback(state: TournamentState, a: StandingRow, b: StandingRow): number {
  return (
    b.points - a.points ||
    b.goalDiff - a.goalDiff ||
    b.goalsFor - a.goalsFor ||
    rosterIndexOf(state, a.teamId) - rosterIndexOf(state, b.teamId)
  );
}

/**
 * When a 4-metre shootout is needed. Level points alone are not a tie to
 * play off: goal difference is the next sporting tiebreaker, and only when it
 * is level too does the place have to be decided from the 4-metre line.
 */
export function needsCustomShootout(a: StandingRow, b: StandingRow): boolean {
  return a.points === b.points && a.goalDiff === b.goalDiff;
}

/** Has the host already recorded a shootout between these two teams? */
export function hasCustomTieBreak(state: TournamentState, groupId: string, aId: string, bId: string): boolean {
  return (state.custom?.tieBreaks ?? []).some(
    (tie) =>
      tie.groupId === groupId &&
      ((tie.winnerId === aId && tie.loserId === bId) || (tie.winnerId === bId && tie.loserId === aId)),
  );
}

/**
 * The published table order. Goal difference is a sporting tiebreaker and
 * always outranks a stored shootout answer; only pairs level on both points
 * and goal difference use the answer, whose net keeps a chain of three or more
 * teams transitive. Everything else keeps the ordinary cascade.
 */
export function compareCustomRows(state: TournamentState, a: StandingRow, b: StandingRow): number {
  const fallback = compareCustomFallback(state, a, b);

  if (!needsCustomShootout(a, b)) return fallback;

  const breaks = state.custom?.tieBreaks ?? [];

  const net = (id: string): number =>
    breaks.reduce(
      (sum, tie) => sum + (tie.winnerId === id ? 1 : tie.loserId === id ? -1 : 0),
      0,
    );

  const decision = net(a.teamId) - net(b.teamId);

  return decision === 0 ? fallback : -decision;
}

/**
 * The pairs a host still has to settle. Only completed groups count: a group
 * whose games can still change has no ranking to decide yet.
 */
export function pendingCustomTies(state: TournamentState): CustomTie[] {
  const custom = state.custom;

  if (!custom || state.tournament?.format !== 'custom-tournament') return [];

  const ties: CustomTie[] = [];

  for (const groupId of custom.groupOrder) {
    const group = custom.groups[groupId];
    const rows = custom.tables[groupId];

    if (!group || !rows || !customGroupComplete(state, groupId)) continue;

    // A group whose order the admin set by hand has no open shootout pair.
    if (isValidGroupOrder(group.teamIds, custom.manualOrders?.[groupId])) continue;

    const played = rows.filter((row) => row.played > 0).sort((a, b) => compareCustomFallback(state, a, b));

    for (let index = 0; index + 1 < played.length; index += 1) {
      const a = played[index];
      const b = played[index + 1];

      if (!a || !b || !needsCustomShootout(a, b)) continue;

      if (hasCustomTieBreak(state, groupId, a.teamId, b.teamId)) continue;

      ties.push({ groupId, groupName: group.name, aId: a.teamId, bId: b.teamId });
    }
  }

  return ties;
}

/* ------------------------------------------------------------------ */
/* Final places: Verlängerung, then shootout                           */
/* ------------------------------------------------------------------ */

/**
 * A final-place game is a custom match that awards two places. Group games
 * draw like any round-robin; a level placement game decides nothing and has to
 * be settled in two steps, so the same rule is shared by the engine and the
 * warning banners.
 */
export function isCustomPlacementGame(match: Match): boolean {
  return Boolean(match.custom && match.custom.places && !match.custom.groupId);
}

/** The required Verlängerung is exactly one half of the game. */
export function customOvertimeSeconds(match: Match, configuredDurationSec?: number): number {
  const timer = match.timer;
  const halves = timer.periodCount === 1 ? 1 : 2;

  // Base the extra half on the match's configured length, not on a clock the
  // operator may have retyped mid-game: a clock set to 15 s must not turn the
  // Verlängerung into 8 s. Fall back to the running half for older snapshots.
  const configured = configuredDurationSec ?? 0;

  const half =
    configured > 0
      ? configured / halves
      : timer.periodDurationSec > 0
        ? timer.periodDurationSec
        : timer.durationSec;

  return Math.max(1, Math.round(half));
}

/**
 * Extra time belongs after full time: the second half (or the only half of a
 * one-half game) must be over and the board must read 0:00. The same rule is
 * used by the engine and by the field-card button, so the button cannot offer
 * a step the server would refuse.
 */
export function canRecordOvertime(match: Match, now: number): boolean {
  if (match.state === 'FINISHED' || match.state === 'CANCELLED') return false;

  if (!match.participantAId || !match.participantBId) return false;

  if (match.scoreA !== match.scoreB || match.overtime) return false;

  const timer = match.timer;

  if (timer.periodCount === 2 && timer.period !== 2) return false;

  return timer.expired || periodLeftSec(timer, now) <= 0;
}

/**
 * The played Verlängerung can start at any full time, including a one-half
 * game that never had a "second period". Used by the field-card button, the
 * end dialog and the engine, so no screen offers a step the server refuses.
 */
export function canPlayOvertime(match: Match, now: number): boolean {
  if (match.state === 'CANCELLED') return false;

  if (!match.participantAId || !match.participantBId) return false;

  if (match.scoreA !== match.scoreB || match.overtime) return false;

  return match.state === 'FINISHED' || match.timer.expired || periodLeftSec(match.timer, now) <= 0;
}

/** True once a played Verlängerung is itself level and needs a shootout. */
export function customOvertimeLevel(match: Match): boolean {
  const overtime = match.overtime;

  if (!overtime) return false;

  return match.scoreA - overtime.regulationA === match.scoreB - overtime.regulationB;
}

export interface CustomPlaceTie {
  matchId: string;
  roundName: string;
  position: number;
  aId: string | null;
  bId: string | null;
  /** `overtime` before the extra time, `shootout` when that is level too. */
  stage: 'overtime' | 'shootout';
  extraTimeSec: number;
}

/**
 * Final-place games whose regulation time is up but whose score is still
 * level. A game whose clock is still running is not a warning: the score can
 * still change. The list drives the banner, never the rule itself -- the
 * engine repeats the same check when the host tries to finish the match.
 */
export function pendingCustomPlaceTies(state: TournamentState): CustomPlaceTie[] {
  if (state.tournament?.format !== 'custom-tournament' || !state.custom) return [];

  return Object.values(state.matches)
    .filter((match) => isCustomPlacementGame(match))
    .filter((match) => match.state !== 'FINISHED' && match.state !== 'CANCELLED')
    .filter((match) => match.participantAId !== null && match.participantBId !== null)
    .filter((match) => match.scoreA === match.scoreB)
    .filter(
      (match) =>
        match.timer.expired || match.state === 'PAUSED' || match.state === 'HALFTIME' || Boolean(match.overtime),
    )
    .map((match): CustomPlaceTie => ({
      matchId: match.id,
      roundName: match.roundName,
      position: match.position,
      aId: match.participantAId,
      bId: match.participantBId,
      stage: match.overtime && customOvertimeLevel(match) ? 'shootout' : 'overtime',
      extraTimeSec: customOvertimeSeconds(match),
    }))
    .sort((a, b) => a.roundName.localeCompare(b.roundName) || a.position - b.position);
}
