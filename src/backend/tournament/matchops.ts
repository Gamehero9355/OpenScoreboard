/**
 * Field and match lifecycle: assigning matches to the two playing fields,
 * starting, pausing, finishing, cancelling and the automatic next-match flow.
 */
import type { FieldId, Match, TournamentState } from '../../shared/types';
import { canChangeSides, homeFieldOf, isLiveMatchState, tournamentFieldIds } from '../../shared/matchUtils';
import { canPlayOvertime, customOvertimeSeconds } from '../../shared/customTies';
import { EngineError } from '../util/errors';
import { recalculateRadball, schedulableOn, teamLiveMatches } from './radball';
import { recalculateCustomTournament } from './customRounds';
import { assertFinalPhaseDependency, requiresShootout } from './radball10';
import { completeMatch, finaliseTournament, releaseField, resolveBracket } from './resolve';
import { assertNoDownstreamProgress, resetScores } from './scoring';
import {
  type Ctx,
  type Mutation,
  clearBreak,
  isOnField,
  notify,
  participantName,
  pushEvent,
  startBreak,
  startTimer,
  stopTimer,
  touchMatch,
} from './state';

/* ------------------------------------------------------------------ */
/* Selectors                                                          */
/* ------------------------------------------------------------------ */

/** Ready matches that are not on a field yet, in queue order. The rank map
 *  keeps the sort from running an `indexOf` per comparison over every call --
 *  this selector runs on each field's "next match" lookup and after every
 *  finish. */
function readyMatches(state: TournamentState): Match[] {
  const rank = new Map(state.matchOrder.map((id, index) => [id, index]));

  return Object.values(state.matches)
    .filter((m) => m.state === 'READY' && !m.fieldId)
    .sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
        a.round - b.round ||
        a.position - b.position,
    );
}

/**
 * The next match a field may be given.
 *
 * The field's own matches come first (both players were registered on it), then
 * matches that belong to no single field -- a pairing whose winner is not known
 * yet or that mixes both fields -- because either field may host those. A match
 * owned by another field is never handed over, which is what keeps Field 1's
 * queue from being played on Field 2. Without a field (the generic "next match"
 * call) this is plain queue order.
 */
export function getNextAvailableMatch(state: TournamentState, fieldId?: FieldId): Match | null {
  const ready = readyMatches(state);

  if (ready.length === 0) return null;

  if (!fieldId) return ready[0] ?? null;
  const own = ready.find((m) => homeFieldOf(state, m) === fieldId);

  if (own) return own;

  return ready.find((m) => homeFieldOf(state, m) === null) ?? null;
}

/* ------------------------------------------------------------------ */
/* Field assignment                                                   */
/* ------------------------------------------------------------------ */

export function assignMatchToField(
  state: TournamentState,
  matchId: string,
  fieldId: FieldId,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');
  const field = state.fields[fieldId];

  if (!field) throw new EngineError('FIELD_NOT_FOUND', `Field ${fieldId} does not exist.`);

  if (match.state === 'FINISHED') throw new EngineError('INVALID_STATE', 'That match is already finished.');

  if (match.state === 'CANCELLED') throw new EngineError('INVALID_STATE', 'That match was cancelled.');
  // Checked before the generic "no participants" refusal, because that one would
  // be true and useless: a final waiting on its semifinals has no participants
  // *for a reason*, and the operator needs to be told which reason.
  assertFinalPhaseDependency(state, match);

  if (!match.participantAId || !match.participantBId) {
    throw new EngineError('INVALID_STATE', 'Both participants must be known before the match can be played.');
  }

  if (match.fieldId === fieldId) return;

  // Server-side hard validation (§17): a team may never sit on two fields at
  // once. The UI hint is secondary; this rule is enforced on every command.
  for (const teamId of [match.participantAId, match.participantBId]) {
    if (!teamId) continue;

    const clash = teamLiveMatches(state, teamId).find(
      (live) => live.id !== matchId && live.fieldId !== null && live.fieldId !== fieldId,
    );

    if (clash && clash.fieldId) {
      throw new EngineError(
        'TEAM_BUSY',
        `${participantName(state, teamId)} is already on ${state.fields[clash.fieldId]?.name ?? 'another field'} (${clash.roundName}). A team cannot play on two fields at once.`,
        { fieldId, matchId: clash.id },
      );
    }
  }

  const occupant = field.matchId ? state.matches[field.matchId] : null;

  if (occupant && occupant.id !== matchId) {
    if (isLiveMatchState(occupant.state)) {
      throw new EngineError(
        'FIELD_BUSY',
        `${field.name} is running ${occupant.roundName}. Finish or unassign it first.`,
        { fieldId, matchId: occupant.id },
      );
    }

    occupant.fieldId = null;

    if (occupant.state === 'ASSIGNED') occupant.state = 'READY';
    touchMatch(mut, occupant.id);
    pushEvent(
      mut,
      'MATCH_UNASSIGNED',
      { key: 'event.matchUnassigned', params: { round: occupant.roundName, field: field.name } },
      { fieldId, matchId: occupant.id },
    );
  }

  if (match.fieldId && match.fieldId !== fieldId) {
    const previousField = state.fields[match.fieldId];

    if (previousField) {
      previousField.matchId = null;
      mut.fields.add(previousField.id);
    }
  }

  match.fieldId = fieldId;

  if (match.state !== 'RUNNING' && match.state !== 'PAUSED' && match.state !== 'HALFTIME') match.state = 'ASSIGNED';
  field.matchId = match.id;
  mut.fields.add(fieldId);
  touchMatch(mut, match.id);
  pushEvent(
    mut,
    'MATCH_ASSIGNED',
    { key: 'event.matchAssigned', params: { round: match.roundName, field: field.name } },
    { fieldId, matchId: match.id },
  );
  mut.urgency = 'immediate';
  void ctx;
}

export function unassignField(
  state: TournamentState,
  fieldId: FieldId,
  ctx: Ctx,
  mut: Mutation,
): void {
  const field = state.fields[fieldId];

  if (!field) throw new EngineError('FIELD_NOT_FOUND', `Field ${fieldId} does not exist.`);
  const match = field.matchId ? state.matches[field.matchId] : null;

  if (match) {
    if (isLiveMatchState(match.state)) {
      throw new EngineError(
        'FIELD_BUSY',
        `The game "${match.roundName}" is still running. End or reset it before clearing ${field.name}.`,
      );
    }

    match.fieldId = null;

    if (match.state === 'ASSIGNED') match.state = 'READY';
    touchMatch(mut, match.id);
    pushEvent(
      mut,
      'MATCH_UNASSIGNED',
      { key: 'event.matchUnassigned', params: { round: match.roundName, field: field.name } },
      { fieldId, matchId: match.id },
    );
  }

  field.matchId = null;
  mut.fields.add(fieldId);
  mut.urgency = 'immediate';
  void ctx;
}

export function swapFields(state: TournamentState, mut: Mutation, fieldA: FieldId = '1', fieldB: FieldId = '2'): void {
  const a = state.fields[fieldA];
  const b = state.fields[fieldB];

  if (!a || !b) throw new EngineError('FIELD_NOT_FOUND', 'One of the selected fields does not exist.');
  const aMatch = a.matchId ? state.matches[a.matchId] : null;
  const bMatch = b.matchId ? state.matches[b.matchId] : null;

  if (aMatch && isLiveMatchState(aMatch.state)) {
    throw new EngineError('FIELD_BUSY', 'Stop the running match before swapping fields.');
  }

  if (bMatch && isLiveMatchState(bMatch.state)) {
    throw new EngineError('FIELD_BUSY', 'Stop the running match before swapping fields.');
  }

  a.matchId = bMatch?.id ?? null;
  b.matchId = aMatch?.id ?? null;

  if (aMatch) {
    aMatch.fieldId = fieldB;
    touchMatch(mut, aMatch.id);
  }

  if (bMatch) {
    bMatch.fieldId = fieldA;
    touchMatch(mut, bMatch.id);
  }

  mut.fields.add(fieldA);
  mut.fields.add(fieldB);
  pushEvent(mut, 'FIELD_UPDATED', {
    key: 'event.fieldsSwapped',
    params: { one: a.name, two: b.name },
  });
  mut.urgency = 'immediate';
}

export function autoAssign(state: TournamentState, ctx: Ctx, mut: Mutation): FieldId[] {
  const assigned: FieldId[] = [];

  for (const fieldId of tournamentFieldIds(state)) {
    if (state.fields[fieldId]?.matchId) continue;
    const next = nextSchedulableMatch(state, fieldId, ctx.now);

    // Keep going rather than stopping: the first field having nothing of its own
    // left must not keep a later field from picking up a match it does own.
    if (!next) continue;
    assignMatchToField(state, next.id, fieldId, ctx, mut);
    assigned.push(fieldId);
  }

  return assigned;
}

/**
 * The next match a field may take, availability-aware. Generic tournaments get
 * the plain queue order; Radball additionally skips matches whose team is
 * still busy on the other field or inside its minimum rest period (§16/§18) --
 * but only when a later, playable match exists. Valid scheduling always beats
 * filling the field.
 */
export function nextSchedulableMatch(state: TournamentState, fieldId: FieldId, now: number): Match | null {
  const next = getNextAvailableMatch(state, fieldId);

  if (!next) return null;

  if (state.tournament?.format !== 'radball') return next;

  if (schedulableOn(state, next, fieldId, now)) return next;
  const rank = new Map(state.matchOrder.map((id, index) => [id, index]));

  const ready = Object.values(state.matches)
    .filter((m) => m.state === 'READY' && !m.fieldId)
    .filter((m) => {
      const home = homeFieldOf(state, m);

      return home === fieldId || home === null;
    })
    .sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
        a.round - b.round ||
        a.position - b.position,
    );

  return ready.find((m) => m.id !== next.id && schedulableOn(state, m, fieldId, now)) ?? null;
}

/* ------------------------------------------------------------------ */
/* Field ownership (prevents two operators fighting over one field)    */
/* ------------------------------------------------------------------ */

export function claimField(
  state: TournamentState,
  fieldId: FieldId,
  force: boolean,
  ctx: Ctx,
  mut: Mutation,
): void {
  const field = state.fields[fieldId];

  if (!field) throw new EngineError('FIELD_NOT_FOUND', `Field ${fieldId} does not exist.`);
  const claim = ctx.actor;

  if (field.controlledBy && field.controlledBy !== claim && !force) {
    throw new EngineError(
      'FIELD_LOCKED',
      `${field.name} is currently controlled by ${field.controlledBy}. Ask the host to release it.`,
      { fieldId, controlledBy: field.controlledBy },
    );
  }

  if (field.controlledBy === claim) return;
  field.controlledBy = claim;
  field.controlledSince = ctx.now;
  mut.fields.add(fieldId);
  pushEvent(
    mut,
    'FIELD_CLAIMED',
    { key: 'event.fieldClaimed', params: { field: field.name, claim } },
    { fieldId },
  );
  mut.urgency = 'immediate';
}

export function releaseFieldClaim(
  state: TournamentState,
  fieldId: FieldId,
  force: boolean,
  ctx: Ctx,
  mut: Mutation,
): void {
  const field = state.fields[fieldId];

  if (!field) throw new EngineError('FIELD_NOT_FOUND', `Field ${fieldId} does not exist.`);

  if (field.controlledBy && field.controlledBy !== ctx.actor && !force) {
    throw new EngineError('FIELD_LOCKED', `${field.name} is controlled by ${field.controlledBy}.`, { fieldId });
  }

  field.controlledBy = null;
  field.controlledSince = null;
  mut.fields.add(fieldId);
  pushEvent(mut, 'FIELD_RELEASED', { key: 'event.fieldReleased', params: { field: field.name } }, { fieldId });
  mut.urgency = 'immediate';
}

/* ------------------------------------------------------------------ */
/* Match lifecycle                                                    */
/* ------------------------------------------------------------------ */

export function startMatch(
  state: TournamentState,
  matchId: string,
  fieldId: FieldId | undefined,
  ctx: Ctx,
  mut: Mutation,
): void {
  // Before `requirePlayable`, deliberately: a final waiting on its semifinals has
  // no participants *for a reason*, and "both participants must be known" would
  // send the operator looking for a score problem instead of at the match that is
  // still running.
  const target = state.matches[matchId];

  if (!target) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');
  assertFinalPhaseDependency(state, target);
  const match = requirePlayable(state, matchId);

  // Idempotent on purpose: a double tap on START during a live event must not
  // produce an error banner.
  if (match.state === 'RUNNING') return;

  if (match.state === 'HALFTIME') throw new EngineError('INVALID_STATE', 'Start the second half before continuing.');

  if (match.timer.expired) throw new EngineError('INVALID_STATE', 'This match is already out of time. End or reset it.');

  if (!match.fieldId) {
    if (!fieldId) {
      throw new EngineError('INVALID_STATE', 'Assign the match to a playing field first.');
    }

    // Field placement validates the dependency chain server-side, so a final can
    // never be parked on a field while a semifinal is still running.
    assertFinalPhaseDependency(state, match);
    assignMatchToField(state, matchId, fieldId, ctx, mut);
  }

  assertFinalPhaseDependency(state, match);
  match.state = 'RUNNING';
  match.startedAt = match.startedAt ?? ctx.now;
  startTimer(match.timer, ctx.now);
  touchMatch(mut, match.id);
  pushEvent(
    mut,
    'MATCH_STARTED',
    { key: 'event.matchStarted', params: { round: match.roundName, field: fieldLabel(state, match.fieldId) } },
    { matchId: match.id, fieldId: match.fieldId },
  );
}

export function pauseMatch(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  if (match.state === 'PAUSED') return;

  if (match.state !== 'RUNNING') throw new EngineError('INVALID_STATE', 'Only a running match can be paused.');
  match.state = 'PAUSED';
  stopTimer(match.timer, ctx.now);
  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_PAUSED', { key: 'event.matchPaused', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
  });
}

export function resumeMatch(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  if (match.state === 'RUNNING') return;

  if (match.state === 'HALFTIME') throw new EngineError('INVALID_STATE', 'Start the second half from halftime.');

  if (match.timer.expired) throw new EngineError('INVALID_STATE', 'This match is already out of time. End or reset it.');

  if (match.state !== 'PAUSED') throw new EngineError('INVALID_STATE', 'This match is not paused.');
  match.state = 'RUNNING';
  startTimer(match.timer, ctx.now);
  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_RESUMED', { key: 'event.matchResumed', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
  });
}

/**
 * Leave halftime and prepare the second half. With `startNow` false the match
 * waits in PAUSED at the start of the second half: the wall returns to the
 * score board, and the clock only starts when the host starts the second half.
 */
function prepareSecondHalf(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
  startNow: boolean,
): void {
  const match = requirePlayable(state, matchId);

  if (match.state !== 'HALFTIME') throw new EngineError('INVALID_STATE', 'This match is not at halftime.');

  if (match.timer.periodCount !== 2) throw new EngineError('INVALID_STATE', 'This match has no second half.');

  if (match.timer.period !== 1) throw new EngineError('INVALID_STATE', 'This match has already started its second half.');
  // Fold any segment still marked running before the new half's base is taken.
  // A stale `running` flag otherwise leaves `startTimer` no-oping with the old
  // anchor, which folds the whole break into the second half.
  stopTimer(match.timer, ctx.now);
  // The second half is a fresh period on the length the match was set up with.
  // A clock retyped during the first half rewrote `periodDurationSec` so the
  // typed time landed on the board; without this restore that drift surfaced
  // here as a 5:15, 4:15 or 0:30 second half.
  const configuredHalf = match.timer.configuredPeriodDurationSec;

  if (configuredHalf !== undefined && Number.isFinite(configuredHalf) && configuredHalf > 0) {
    match.timer.periodDurationSec = configuredHalf;
    match.timer.durationSec = configuredHalf * match.timer.periodCount;
  }

  match.timer.period = 2;
  match.timer.periodStartElapsedMs = match.timer.elapsedMs;
  match.timer.expired = false;
  // The pause is over: nothing is counting down any more.
  clearBreak(match.timer);
  match.state = startNow ? 'RUNNING' : 'PAUSED';

  if (startNow) startTimer(match.timer, ctx.now);

  // The host asked for a change of ends: flip the display orientation now that
  // the second half starts. Scores stay with their teams -- only the sides move.
  if (canChangeSides(match) && (match.sideChange === true || match.custom?.sideChange === true)) {
    flipSides(match);
    pushEvent(mut, 'MATCH_SIDES_SWAPPED', { key: 'event.matchSidesSwapped', params: { round: match.roundName } }, {
      matchId: match.id,
      fieldId: match.fieldId,
    });
  }

  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_SECOND_HALF_STARTED', { key: 'event.matchSecondHalf', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
  });
}

/** End the halftime pause: show the score board with the second half ready to start. */
export function endPause(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  prepareSecondHalf(state, matchId, ctx, mut, false);
}

export function startSecondHalf(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  prepareSecondHalf(state, matchId, ctx, mut, true);
}

/**
 * Flip which team is shown on which side, without touching either score. The
 * custom-tournament meta is kept in step for snapshots and mirrors that still
 * read the legacy fields.
 */
function flipSides(match: Match): void {
  match.sidesSwapped = !(match.sidesSwapped === true);

  if (match.custom) {
    match.custom.sidesSwapped = match.sidesSwapped;

    if (match.sideChange !== undefined) match.custom.sideChange = match.sideChange;
  }
}

/** Change which team is shown on which side, without touching either score. */
export function swapSides(state: TournamentState, matchId: string, mut: Mutation): void {
  const match = requirePlayable(state, matchId);

  if (!canChangeSides(match)) {
    throw new EngineError('INVALID_STATE', 'Side changes are only available for matches that offer them.');
  }

  flipSides(match);
  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_SIDES_SWAPPED', { key: 'event.matchSidesSwapped', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
  });
}

/**
 * Hold or resume the break countdown.
 *
 * At halftime the field card's clock shows the break, not the match time, and
 * the operator may need to stop it while the teams are not back yet. Holding
 * it stores the time still to run and clears the anchor; resuming puts the
 * same time back on a fresh anchor. The second half stays the host's call.
 */
export function toggleBreak(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  if (match.state !== 'HALFTIME') {
    throw new EngineError('INVALID_STATE', 'Only a match at its break can hold the break clock.');
  }

  const timer = match.timer;

  if (timer.breakEndsAt !== null) {
    timer.breakRemainingMs = Math.max(0, timer.breakEndsAt - ctx.now);
    timer.breakEndsAt = null;
  } else if (timer.breakRemainingMs !== null) {
    timer.breakEndsAt = ctx.now + timer.breakRemainingMs;
    timer.breakRemainingMs = null;
  } else {
    // No break clock is running (an old snapshot without a break anchor).
    return;
  }

  touchMatch(mut, match.id);
  pushEvent(mut, 'TIMER_UPDATED', { key: 'event.breakHeld', params: {} }, {
    matchId,
    fieldId: match.fieldId,
  });
}

/**
 * Set the time left on the break clock.
 *
 * At halftime the field card's clock shows the break, not the match time, so
 * editing that clock has to move the break countdown. A running break gets a
 * fresh anchor; a held break keeps its remaining time as data. The half and its
 * length are untouched -- the host still decides when the second half starts.
 */
export function setBreakTime(
  state: TournamentState,
  matchId: string,
  remainingSec: number,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  if (match.state !== 'HALFTIME') {
    throw new EngineError('INVALID_STATE', 'Only a match at its break can have its break time changed.');
  }

  const timer = match.timer;
  const remainingMs = Math.max(0, remainingSec) * 1000;

  if (timer.breakRemainingMs !== null) {
    // A held break stays held: only the frozen time changes.
    timer.breakRemainingMs = remainingMs;
  } else {
    // A running break -- or an old snapshot without a break anchor -- starts
    // from the moment the operator typed the new length.
    timer.breakEndsAt = ctx.now + remainingMs;
    timer.breakRemainingMs = null;
  }

  touchMatch(mut, match.id);
  pushEvent(mut, 'TIMER_UPDATED', { key: 'event.breakTimeUpdated', params: { round: match.roundName } }, {
    matchId,
    fieldId: match.fieldId,
  });
}

/**
 * Play a Verlängerung from a finished draw.
 *
 * The end dialog can record extra goals without playing them, but a host may
 * rather replay the tie as an extra half: remember the regulation score, reopen
 * the match and run one fresh period. The clock already reads "Verlängerung"
 * while `overtime` is set, and the final score minus the regulation score is
 * the result of that half.
 */
export function startOvertime(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  // Reached from the end dialog at full time, or from the finish overlay after
  // a draw was recorded. Both are the same decision: play one more half.
  if (!canPlayOvertime(match, ctx.now)) {
    throw new EngineError('INVALID_STATE', 'Extra time can only start at full time of a level match.');
  }

  if (match.scoreA !== match.scoreB) {
    throw new EngineError('INVALID_STATE', 'Extra time only applies to a level match.');
  }

  if (match.overtime) {
    throw new EngineError('INVALID_STATE', 'This match has already had its Verlängerung.');
  }

  const durationSec = customOvertimeSeconds(match, state.settings.defaultMatchDurationSec);

  match.overtime = { regulationA: match.scoreA, regulationB: match.scoreB, durationSec };

  const timer = match.timer;

  // Reuse the current period as the extra half: set its length to the
  // configured half and rebase it, without touching `durationSec` or
  // `periodCount` so a reset still restores the normal two-half clock. The
  // clock may have been retyped short mid-game -- the extra half must not
  // inherit that.
  stopTimer(timer, ctx.now);
  clearBreak(timer);
  timer.periodDurationSec = durationSec;
  timer.periodStartElapsedMs = timer.elapsedMs;
  timer.expired = false;
  match.state = 'RUNNING';
  startTimer(timer, ctx.now);

  // Finishing released the field. Put the replayed match back on it so the
  // operator panel and the display still have something to show.
  if (match.fieldId) {
    const field = state.fields[match.fieldId];

    if (field && !field.matchId) {
      field.matchId = match.id;
      mut.fields.add(match.fieldId);
    }
  }

  touchMatch(mut, match.id);
  pushEvent(mut, 'SCORE_UPDATED', { key: 'event.overtimeStarted', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
  });
  mut.urgency = 'immediate';
}

/**
 * Put a match at its break.
 *
 * The host's "End 1st half" is the only way into the break. The clock running
 * out just stops the clock and waits -- the hall decides when the teams change
 * over. Keeping the decision here means one place sets the stopped clock, the
 * break countdown and the halftime score.
 *
 * The clock stops at the end of the period, exactly as it does when the clock
 * runs out on its own: the half is over, so the wall reads zero and not the
 * time that was left on it. A board that still showed 06:50 while the card
 * offered to start the second half would read as a clock that was somehow
 * still running. The second half still gets its full length, because
 * `startSecondHalf` reads the period length, not the time the first half
 * happened to take.
 */
export function enterHalftime(
  state: TournamentState,
  match: Match,
  mut: Mutation,
  now: number,
): void {
  // Keep the run anchor on the event so the operator page can tell that this
  // halftime belongs to the clock run whose horn already rang at 00:00.
  const runAnchorAt = match.timer.anchorAt;
  stopTimer(match.timer, now);
  match.timer.elapsedMs = match.timer.periodStartElapsedMs + match.timer.periodDurationSec * 1000;
  // The break gets a countdown of its own, so the hall can see how long the
  // pause has been running. It stops at zero; the second half is still the
  // host's call.
  startBreak(match.timer, now, state.settings.breakDurationSec);
  match.state = 'HALFTIME';
  // The score the teams had when the half ended, for the result sheet: a game
  // is reported as its two halves as well as its final whistle.
  match.halftimeScore = { a: match.scoreA, b: match.scoreB };
  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_HALFTIME', { key: 'event.matchHalftime', params: { round: match.roundName } }, {
    matchId: match.id,
    fieldId: match.fieldId,
    data: { anchorAt: runAnchorAt },
  });
}

/**
 * End the running half.
 *
 * The clock reaching the end of a period only stops the clock. The hall still
 * decides when the break comes: the coach waves the teams over early, the half
 * has run its full length and the teams are ready, or the hall simply wants the
 * break now. This puts the match at halftime, so the teams change over and the
 * same control then offers to start the second half.
 *
 * Only the first half can be ended this way. The second half is the last
 * period of the match, and ending it is ending the match -- which is what
 * "End match" does, with the winner still to be decided.
 */
export function endHalf(state: TournamentState, matchId: string, ctx: Ctx, mut: Mutation): void {
  const match = requirePlayable(state, matchId);

  if (match.timer.periodCount !== 2) {
    throw new EngineError('INVALID_STATE', 'This match is played in one half, so there is no break to go to.');
  }

  if (match.state === 'HALFTIME') {
    throw new EngineError('INVALID_STATE', 'This match is already at halftime.');
  }

  if (match.state === 'FINISHED' || match.state === 'CANCELLED') {
    throw new EngineError('INVALID_STATE', 'This match is already over.');
  }

  if (match.timer.period !== 1) {
    throw new EngineError('INVALID_STATE', 'This match is already in the second half.');
  }

  if (match.state !== 'RUNNING' && match.state !== 'PAUSED') {
    throw new EngineError('INVALID_STATE', 'Start the match before ending a half.');
  }

  enterHalftime(state, match, mut, ctx.now);
}

export function cancelMatch(
  state: TournamentState,
  matchId: string,
  ctx: Ctx,
  mut: Mutation,
): void {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (match.state === 'CANCELLED') throw new EngineError('INVALID_STATE', 'That match is already cancelled.');
  // Same guard as reset and correction: a cancelled fixture changes what feeds
  // the next round (or the Radball group ranking), and a downstream match that
  // already ran would keep its stale teams while the bracket re-derives around
  // it -- the "holds both 1st and 4th place" class of silent corruption.
  assertNoDownstreamProgress(state, match);
  stopTimer(match.timer, ctx.now);
  match.state = 'CANCELLED';
  match.winnerId = null;
  match.loserId = null;

  if (match.fieldId !== null && isOnField(state, match)) releaseField(state, match.fieldId, mut);
  match.fieldId = null;
  touchMatch(mut, match.id);
  pushEvent(mut, 'MATCH_CANCELLED', { key: 'event.matchCancelled', params: { round: match.roundName } }, {
    matchId: match.id,
  });
  resolveBracket(state, ctx, mut);
  finaliseTournament(state, ctx, mut);
  recalculateRadball(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);
}

export function resetMatch(state: TournamentState, matchId: string, ctx: Ctx, mut: Mutation): void {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (match.state === 'CANCELLED') {
    match.state = match.fieldId ? 'ASSIGNED' : 'READY';
    touchMatch(mut, match.id);
    resolveBracket(state, ctx, mut);
    // Reactivating a cancelled Radball fixture re-opens its group: the
    // standings marks, qualification and dependent decisions have to follow,
    // the same rollback a reset result gets below. `locked` is deliberately
    // left as it was -- the fixtures that carry the flag (Radball groups,
    // manual fixtures, the grand-final reset) are pinned so resolveBracket
    // never re-derives their sides.
    recalculateRadball(state, ctx, mut);
    recalculateCustomTournament(state, ctx, mut);
    pushEvent(mut, 'MATCH_RESET', { key: 'event.matchReactivated', params: { round: match.roundName } }, {
      matchId: match.id,
    });

    return;
  }

  resetScores(state, match, ctx, mut);
  resolveBracket(state, ctx, mut);
  // A reset result (a rollback of a Radball result) must pull back the
  // dependent standings, qualification and decisions with it (§30).
  recalculateRadball(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);
}

export function setMatchReady(
  state: TournamentState,
  matchId: string,
  ready: boolean,
  mut: Mutation,
): void {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (ready && !match.participantAId && !match.participantBId) {
    throw new EngineError('INVALID_STATE', 'This match has no participants yet.');
  }

  match.locked = true;
  match.state = ready
    ? match.participantAId && match.participantBId
      ? match.fieldId
        ? 'ASSIGNED'
        : 'READY'
      : 'WAITING'
    : 'WAITING';
  touchMatch(mut, match.id);
  pushEvent(
    mut,
    'BRACKET_UPDATED',
    ready
      ? { key: 'event.matchReady', params: { round: match.roundName } }
      : { key: 'event.matchNotReady', params: { round: match.roundName } },
    { matchId: match.id },
  );
}

export interface FinishInput {
  matchId: string;
  winner: 'A' | 'B' | null;
  force: boolean;
}

/**
 * Mark a game as decided by a 4-metre shootout from the field card, with no
 * dialog. The score on the board is kept as the shootout score; the match is
 * left running so the host still finishes it through the normal flow.
 */
export function recordShootout(
  state: TournamentState,
  matchId: string,
  _ctx: Ctx,
  mut: Mutation,
): void {
  const match = requirePlayable(state, matchId);

  const winner: 'A' | 'B' | null =
    match.scoreA > match.scoreB ? 'A' : match.scoreB > match.scoreA ? 'B' : null;

  match.shootoutDecision = {
    winnerId: winner === 'A' ? match.participantAId : winner === 'B' ? match.participantBId : null,
    a: match.scoreA,
    b: match.scoreB,
  };
  pushEvent(mut, 'SCORE_UPDATED', { key: 'event.shootoutDecision', params: { round: match.roundName } }, {
    matchId,
    fieldId: match.fieldId,
  });
  touchMatch(mut, match.id);
}

/**
 * Finish a level game by picking the shootout winner on the field card.
 * The score on the board at that moment becomes the shootout score in the
 * match record, so the result sheet can show it beside the playing time.
 */
export function recordShootoutDecision(
  state: TournamentState,
  matchId: string,
  winner: 'A' | 'B',
  ctx: Ctx,
  mut: Mutation,
): Match {
  const match = requirePlayable(state, matchId);

  if (match.scoreA !== match.scoreB) {
    throw new EngineError('INVALID_STATE', 'A shootout only decides a level match.');
  }

  match.shootoutDecision = {
    winnerId: winner === 'A' ? match.participantAId : match.participantBId,
    a: match.scoreA,
    b: match.scoreB,
  };
  pushEvent(mut, 'SCORE_UPDATED', { key: 'event.shootoutDecision', params: { round: match.roundName } }, {
    matchId,
    fieldId: match.fieldId,
  });
  touchMatch(mut, match.id);

  return finishMatch(state, { matchId, winner, force: false }, ctx, mut);
}

export function finishMatch(
  state: TournamentState,
  input: FinishInput,
  ctx: Ctx,
  mut: Mutation,
): Match {
  const match = state.matches[input.matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (match.state === 'FINISHED') {
    throw new EngineError(
      'DUPLICATE_RESULT',
      `${match.roundName} was already finished. Use reset or correct score to change the result.`,
    );
  }

  if (match.state === 'CANCELLED') {
    throw new EngineError('INVALID_STATE', 'This match was cancelled. Reactivate it before ending it.');
  }

  if (!match.participantAId || !match.participantBId) {
    throw new EngineError('INVALID_STATE', 'Both participants must be known before the match can be ended.');
  }

  const meta = match.radball;
  const isDecision = meta?.kind === 'decision';
  // A level final-place game is decided by an explicit winner, just like any
  // other custom game. The host may record a Verlängerung or a shootout first,
  // but neither is forced: the control overlay offers both as optional steps.

  let winnerId: string | null = null;

  if (input.winner === 'A') winnerId = match.participantAId;
  else if (input.winner === 'B') winnerId = match.participantBId;
  else if (match.scoreA > match.scoreB) winnerId = match.participantAId;
  else if (match.scoreB > match.scoreA) winnerId = match.participantBId;
  else if (isDecision || requiresShootout(state, match)) {
    // §13 and §27: a level decision or final-phase match is NOT finished. It has
    // to be settled at the 4-metre line first. Never recorded as a draw and
    // never picked silently -- an undefended 5th place would break the format.
    // *Which* matches demand this is the ruleset's answer, not the UI's.
    if (!meta?.shootout || !meta.shootout.decided || !meta.shootout.winnerId) {
      throw new EngineError(
        'SHOOTOUT_REQUIRED',
        `${match.roundName} is level at ${match.scoreA}:${match.scoreB}. Record the 4-meter shootout to decide it.`,
        { matchId: match.id },
      );
    }

    winnerId = meta.shootout.winnerId;
  } else if (meta) {
    // §6: a level Radball group match is a legal draw worth one point to each
    // team -- never a "pick a winner" situation.
    winnerId = null;
  } else if (match.custom && !match.custom.groupId) {
    // A custom tournament's round and placement games always decide something
    // -- a slot downstream or a final place -- so a level score is not a
    // result. The host picks a winner explicitly; group games draw like any
    // other round-robin fixture (subject to `allowDraws` below).
    throw new EngineError(
      'NO_WINNER',
      `The score is level at ${match.scoreA}:${match.scoreB}. Choose the winner explicitly.`,
      { matchId: match.id },
    );
  } else if (state.settings.allowDraws || (input.force && ctx.role === 'admin')) winnerId = null;
  else {
    throw new EngineError(
      'NO_WINNER',
      `The score is level at ${match.scoreA}:${match.scoreB}. Choose the winner explicitly.`,
      { matchId: match.id },
    );
  }

  const loserId = winnerId === match.participantAId ? match.participantBId : winnerId === match.participantBId ? match.participantAId : null;
  const fieldId = match.fieldId;
  completeMatch(match, winnerId, loserId, ctx, mut);

  if (fieldId) {
    releaseField(state, fieldId, mut);
    mut.fields.add(fieldId);
  }

  if (isDecision || meta?.matchType) {
    const label = isDecision ? 'Decision match' : match.roundName;
    pushEvent(
      mut,
      'MATCH_FINISHED',
      {
        key: meta?.shootout ? 'event.matchDecidedShootout' : 'event.matchDecided',
        params: { round: label, winner: participantName(state, winnerId), a: match.scoreA, b: match.scoreB },
      },
      { matchId: match.id, fieldId, data: { winnerId, scoreA: match.scoreA, scoreB: match.scoreB, shootout: Boolean(meta?.shootout) } },
    );
    notify(mut, 'info', {
      key: meta?.shootout ? 'notify.matchDecidedShootout' : 'notify.matchDecided',
      params: {
        winner: participantName(state, winnerId),
        // Two shapes of one name: the English line lower-cases it and German
        // capitalises it, so both travel and the client picks by language.
        label: label.toLowerCase(),
        labelTitle: label,
        a: match.scoreA,
        b: match.scoreB,
      },
    });
  } else if (winnerId) {
    pushEvent(
      mut,
      'MATCH_FINISHED',
      {
        key: 'event.matchFinished',
        params: {
          round: match.roundName,
          winner: participantName(state, winnerId),
          a: match.scoreA,
          b: match.scoreB,
        },
      },
      { matchId: match.id, fieldId, data: { winnerId, scoreA: match.scoreA, scoreB: match.scoreB } },
    );
    notify(mut, 'info', {
      key: 'notify.matchWon',
      params: {
        winner: participantName(state, winnerId),
        round: match.roundName,
        a: match.scoreA,
        b: match.scoreB,
      },
    });
  } else {
    pushEvent(mut, 'MATCH_FINISHED', { key: 'event.matchDraw', params: { round: match.roundName } }, {
      matchId: match.id,
      fieldId,
    });
    notify(mut, 'warn', { key: 'notify.matchDraw', params: { round: match.roundName } });
  }

  resolveBracket(state, ctx, mut);
  finaliseTournament(state, ctx, mut);
  // §8/§9: standings, ties, qualification and the champion flow from every
  // finalized result. A settled decision match also unlocks the next step.
  recalculateRadball(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);
  // A team may have been marked absent while this match was being played.
  applySickForfeits(state, ctx, mut);

  if (state.settings.autoAssignNext && fieldId && !state.fields[fieldId]?.matchId) {
    // Only the finished field's own matches (or a match either field may host)
    // follow it: the other field's queue stays where it is.
    const next = nextSchedulableMatch(state, fieldId, ctx.now);

    if (next) assignMatchToField(state, next.id, fieldId, ctx, mut);
  }

  mut.urgency = 'immediate';

  return match;
}

/**
 * Award every game of an absent team 0:5 against it.
 *
 * The team stays in the draw for balance, so its games are finished rather than
 * cancelled and the opponent advances through the normal bracket rules. Games
 * already finished keep their result, and a fixture whose opponent is still a
 * TBD slot waits until that slot is filled -- the next resolution pass finishes
 * it. Marking a team fit again only affects games that have not been played.
 */
export function applySickForfeits(state: TournamentState, ctx: Ctx, mut: Mutation): void {
  const sick = new Set(state.participantOrder.filter((id) => state.participants[id]?.sick === true));

  if (sick.size === 0) return;
  let changed = false;

  // Finishing one match fills a TBD slot in a later one, so walk the draw
  // again until a pass awards nothing new.
  for (let pass = 0; pass <= state.matchOrder.length; pass++) {
    let applied = false;

    for (const id of state.matchOrder) {
      const match = state.matches[id];

      if (!match || match.state === 'FINISHED' || match.state === 'CANCELLED') continue;
      const aId = match.participantAId;
      const bId = match.participantBId;

      if (!aId || !bId) continue;

      const aSick = sick.has(aId);
      const bSick = sick.has(bId);

      if (!aSick && !bSick) continue;
      const scoreA = aSick ? 0 : 5;
      const scoreB = bSick ? 0 : 5;
      const winnerId = aSick ? bId : bSick ? aId : null;
      const loserId = aSick ? aId : bSick ? bId : null;
      const absentId = aSick ? aId : bId;
      const fieldId = match.fieldId;

      match.scoreA = scoreA;
      match.scoreB = scoreB;
      completeMatch(match, winnerId, loserId, ctx, mut);

      if (fieldId) {
        releaseField(state, fieldId, mut);
        mut.fields.add(fieldId);
      }

      pushEvent(
        mut,
        'MATCH_FINISHED',
        {
          key: 'event.sickForfeit',
          params: { round: match.roundName, a: scoreA, b: scoreB, team: state.participants[absentId]?.name ?? '' },
        },
        { matchId: match.id, fieldId, data: { winnerId, scoreA, scoreB, sickForfeit: true } },
      );
      applied = true;
      changed = true;
    }

    if (!applied) break;
    resolveBracket(state, ctx, mut);
  }

  if (!changed) return;
  finaliseTournament(state, ctx, mut);
  recalculateRadball(state, ctx, mut);
  recalculateCustomTournament(state, ctx, mut);
  mut.urgency = 'immediate';
}

export function setTimer(
  state: TournamentState,
  matchId: string,
  patch: { mode?: 'down' | 'up'; durationSec?: number },
  mut: Mutation,
  now = Date.now(),
): void {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');
  const running = match.timer.running;

  // `elapsedMs` holds the finished segments; `anchorAt` starts the live one.
  // Re-anchoring without folding that segment into elapsedMs rewinds the clock
  // by exactly the time already played and delays auto-expiry by the same amount.
  if (running && match.timer.anchorAt !== null) {
    match.timer.elapsedMs = Math.max(0, match.timer.elapsedMs + Math.max(0, now - match.timer.anchorAt));
  }


  if (patch.mode !== undefined) match.timer.mode = patch.mode;

  if (patch.durationSec !== undefined) {
    match.timer.durationSec = patch.durationSec;
    match.timer.periodDurationSec = patch.durationSec / match.timer.periodCount;
    match.timer.expired = false;
    // A length typed before kickoff is the match's configuration (a handwritten
    // schedule, for instance). A retype once play is under way only corrects
    // the clock of the half in progress and must not shorten the one to come.

    if (!isLiveMatchState(match.state)) {
      match.timer.configuredPeriodDurationSec = match.timer.periodDurationSec;
    }

    if (match.state === 'HALFTIME') {
      match.timer.elapsedMs = match.timer.periodDurationSec * 1000;
      match.timer.periodStartElapsedMs = 0;
    } else if (!running && match.state !== 'PAUSED') {
      match.timer.elapsedMs = 0;
      match.timer.period = 1;
      match.timer.periodStartElapsedMs = 0;
    }
  }

  if (running) match.timer.anchorAt = now;
  touchMatch(mut, match.id);
  pushEvent(mut, 'TIMER_UPDATED', { key: 'event.timerUpdated', params: { round: match.roundName } }, {
    matchId: match.id,
  });
}

export function reorderQueue(state: TournamentState, matchIds: string[], mut: Mutation): void {
  const known = matchIds.filter((id) => Boolean(state.matches[id]));
  const missing = state.matchOrder.filter((id) => !known.includes(id));
  state.matchOrder = [...known, ...missing];
  mut.matchOrder = [...state.matchOrder];
  pushEvent(mut, 'MATCH_REORDERED', { key: 'event.queueReordered' });
  mut.urgency = 'immediate';
}

function requirePlayable(state: TournamentState, matchId: string): Match {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('MATCH_NOT_FOUND', 'That match no longer exists.');

  if (!match.participantAId || !match.participantBId) {
    throw new EngineError('INVALID_STATE', 'Both participants must be known before the match can run.');
  }

  return match;
}

function fieldLabel(state: TournamentState, fieldId: FieldId | null): string {
  if (!fieldId) return 'the field';

  return state.fields[fieldId]?.name ?? `field ${fieldId}`;
}
