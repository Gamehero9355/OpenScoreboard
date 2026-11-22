/**
 * Per-field tournament runs.
 *
 * The engines still see exactly one live tournament. A run is a deep copy of
 * every competition slice parked under a field id; loading one swaps it into
 * the live slices. Commands aimed at a background field use the same swap, so
 * several tournaments can advance independently while the UI follows a focus.
 */
import type { FieldId, FieldRun, TournamentState } from '../../shared/types';
import { EngineError } from '../util/errors';
import type { Mutation } from './state';

/** Deep copy: engines mutate live objects in place, so a parked run must be detached. */
function snapshotRun(state: TournamentState, fieldId: FieldId, now: number): FieldRun | null {
  if (!state.tournament) return null;

  // The field's current match lives in the global `fields` slice, not in the
  // competition slices. Save it with the run so a screen on another field can
  // still show the match this tournament had on it.
  const fieldMatchIds: Record<string, string | null> = {};

  const owned = state.tournament.fieldIds?.length
    ? state.tournament.fieldIds
    : Object.keys(state.fields);

  for (const id of owned) fieldMatchIds[id] = state.fields[id]?.matchId ?? null;

  return structuredClone({
    runId: state.tournament.id,
    fieldId,
    name: state.tournament.name,
    tournament: state.tournament,
    participants: state.participants,
    participantOrder: state.participantOrder,
    matches: state.matches,
    matchOrder: state.matchOrder,
    radball: state.radball,
    custom: state.custom,
    sourceSetup: state.sourceSetup,
    fieldMatchIds,
    savedAt: now,
  });
}

/** Copy the live competition slices into a field's parked run. */
export function parkLive(state: TournamentState, fieldId: FieldId, now: number): FieldRun {
  if (!state.fields[fieldId]) throw new EngineError('FIELD_NOT_FOUND', 'That playing field does not exist.');
  const run = snapshotRun(state, fieldId, now);

  if (!run) throw new EngineError('INVALID_STATE', 'No tournament is loaded to park.');
  state.fieldRuns ??= {};
  state.fieldRuns[fieldId] = run;
  state.activeFieldId = fieldId;

  return run;
}

/** Park the live run under every field that plays it, not just one. */
export function parkLiveEverywhere(state: TournamentState, fieldId: FieldId, now: number): FieldRun {
  const run = parkLive(state, fieldId, now);

  for (const [id, existing] of Object.entries(state.fieldRuns ?? {})) {
    if (existing?.runId === run.runId && id !== fieldId) state.fieldRuns[id] = structuredClone(run);
  }

  return run;
}

/** Copy a parked run into the live competition slices. */
export function loadRun(state: TournamentState, fieldId: FieldId): FieldRun {
  const target = state.fieldRuns?.[fieldId];

  if (!target) throw new EngineError('NOT_FOUND', 'No tournament is assigned to that field.');
  const run = structuredClone(target);

  state.tournament = run.tournament;
  state.participants = run.participants;
  state.participantOrder = run.participantOrder;
  state.matches = run.matches;
  state.matchOrder = run.matchOrder;
  state.radball = run.radball;
  state.custom = run.custom;
  state.sourceSetup = run.sourceSetup;
  state.activeFieldId = fieldId;

  // Restore this run's match assignments without disturbing the host-owned
  // field names or operator locks.
  for (const [id, matchId] of Object.entries(run.fieldMatchIds ?? {})) {
    const field = state.fields[id];

    if (field) field.matchId = matchId;
  }

  return run;
}

/** Park the live tournament under this field so it can be recalled later. */
export function parkFieldRun(state: TournamentState, fieldId: FieldId, mut: Mutation, now: number): FieldRun {
  const run = parkLiveEverywhere(state, fieldId, now);

  mut.fieldRuns = true;

  return run;
}

/** Swap a parked tournament into the live slices, parking the current one first. */
export function activateFieldRun(
  state: TournamentState,
  fieldId: FieldId,
  mut: Mutation,
  now: number,
): FieldRun {
  if (!state.fields[fieldId]) throw new EngineError('FIELD_NOT_FOUND', 'That playing field does not exist.');
  const target = state.fieldRuns?.[fieldId];

  if (!target) throw new EngineError('NOT_FOUND', 'No tournament is assigned to that field.');
  const previousField = state.activeFieldId;

  if (previousField && previousField !== fieldId && state.tournament) parkLive(state, previousField, now);
  const oldMatchIds = new Set(Object.keys(state.matches));
  const oldParticipantIds = new Set(Object.keys(state.participants));
  const run = loadRun(state, fieldId);

  run.savedAt = now;
  state.fieldRuns ??= {};
  state.fieldRuns[fieldId] = run;

  // The whole live pool was replaced, so tell every client which old rows to
  // drop and send all of the new ones.
  mut.matches = new Set(Object.keys(state.matches));
  mut.participants = new Set(Object.keys(state.participants));
  mut.removedMatchIds = [...oldMatchIds].filter((id) => !state.matches[id]);
  mut.removedParticipantIds = [...oldParticipantIds].filter((id) => !state.participants[id]);
  mut.matchOrder = [...state.matchOrder];
  mut.participantOrder = [...state.participantOrder];
  mut.tournament = true;
  mut.radball = true;
  mut.custom = true;
  mut.fieldRuns = true;
  mut.urgency = 'immediate';

  return run;
}

/**
 * Loading a new event onto a field invalidates any parked run that needed that
 * field. A custom tournament spanning fields 1 and 2 cannot go on once a
 * different event owns field 1, so every copy of that run is dropped. Runs on
 * disjoint fields are left alone -- several events may still run in parallel.
 */
export function removeRunsNeedingFields(
  state: TournamentState,
  fields: FieldId[],
  mut: Mutation,
): void {
  if (!state.fieldRuns || fields.length === 0) return;

  const taken = new Set(fields);
  const stale = new Set<string>();

  for (const [fieldId, run] of Object.entries(state.fieldRuns)) {
    // SAFETY: `fieldRuns` is keyed by FieldId, so every entry key is one.
    if (!run || taken.has(fieldId as FieldId)) continue;

    // A run without an explicit field list was parked when every configured
    // field belonged to it, so the saved match pins are its field list.
    const used = run.tournament.fieldIds?.length
      ? run.tournament.fieldIds
      : Object.keys(run.fieldMatchIds ?? {});

    // SAFETY: both sources are field-id lists on a previously validated run.
    if (used.some((id) => taken.has(id as FieldId))) stale.add(run.runId);
  }

  if (stale.size === 0) return;

  for (const [fieldId, run] of Object.entries(state.fieldRuns)) {
    if (run && stale.has(run.runId)) delete state.fieldRuns[fieldId];
  }

  mut.fieldRuns = true;
}

/** Forget the parked run for a field without touching the live tournament. */
export function clearFieldRun(state: TournamentState, fieldId: FieldId, mut: Mutation): void {
  if (!state.fields[fieldId]) throw new EngineError('FIELD_NOT_FOUND', 'That playing field does not exist.');

  if (state.fieldRuns) delete state.fieldRuns[fieldId];
  mut.fieldRuns = true;
}
