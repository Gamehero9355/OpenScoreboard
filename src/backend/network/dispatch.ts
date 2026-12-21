/**
 * Command dispatcher -- the only bridge between a browser message and the
 * tournament engine. Everything is validated here: the command name, the
 * payload shape and the permission the session holds.
 */
import { join } from 'node:path';
import {
  COMMANDS,
  isCommandName,
  type CommandName,
  type CommandPayload,
  type CommandSpec,
  type CreateTournamentInput,
  type LibraryTeamInput,
  type ParticipantInput,
} from '../../shared/commands';
import { validateSettingsPatch } from '../../shared/protocol';
import type {
  FieldId,
  JsonValue,
  Match,
  Participant,
  RadballFinalKey,
  TournamentFormat,
  TournamentState,
} from '../../shared/types';
import {
  INFOS_TARGET,
  isBoolean,
  isClockStyle,
  isDisplayScreen,
  isFieldId,
  isNumber,
  isPublicDisplayScreen,
  isRecord,
  isString,
} from '../../shared/types';
import type { AccessControl, SessionScope } from '../auth/access';
import type { TournamentStore } from '../store/store';
import { EngineError } from '../util/errors';
import {
  addManualMatch,
  addParticipant,
  createTournament,
  generateBracketForTournament,
  removeField,
  removeManualMatch,
  removeParticipant,
  reorderParticipants,
  resetTournament,
  setBracketSlot,
  setFieldNames,
  setGroupOrder,
  setManualMatchRoundName,
  setMatchParticipants,
  updateParticipant,
  updateTournament,
} from '../tournament/engine';
import { recordCustomPlacementOvertime, removeCustomGame, resolveCustomTieBreak } from '../tournament/customRounds';
import { pendingCustomTies } from '../../shared/customTies';
import {
  assignMatchToField,
  autoAssign,
  cancelMatch,
  claimField,
  endHalf,
  endPause,
  finishMatch,
  pauseMatch,
  releaseFieldClaim,
  recordShootout,
  recordShootoutDecision,
  resetMatch,
  reorderQueue,
  resumeMatch,
  setBreakTime,
  setMatchReady,
  setTimer,
  startMatch,
  startOvertime,
  startSecondHalf,
  swapFields,
  swapSides,
  toggleBreak,
  unassignField,
} from '../tournament/matchops';
import { correctScore, redoScore, requireMatch, undoScore, updateScore } from '../tournament/scoring';
import {
  createDecisionMatch,
  pendingDecisions,
  recordShootoutAttempt,
  resetShootout,
  runQualification,
} from '../tournament/radball';
import {
  generateFinalPhase,
  setFinalPhaseOrder,
} from '../tournament/radball10';
import {
  activateFieldRun,
  clearFieldRun,
  parkFieldRun,
  parkLiveEverywhere,
  removeRunsNeedingFields,
} from '../tournament/fieldRuns';
import {
  fileFinishedTournament,
  importTournamentSetups,
  removeTournamentSetup,
  renameTournamentSetup,
  saveTournamentSetup,
  type ImportSetupEntry,
  type SaveTournamentSetupInput,
} from '../tournament/saved';
import type { Ctx, Mutation } from '../tournament/state';
import { readSetupFiles, removeSetupFiles, SETUP_FOLDER } from '../store/setupFiles';
import {
  addLibraryTeam,
  importLibraryTeams,
  removeLibraryTeam,
  reorderLibraryTeams,
  updateLibraryTeam,
} from '../tournament/teams';

export interface DispatchDeps {
  store: TournamentStore;
  access: AccessControl;
  createBackupFile?: (kind: 'manual' | 'auto' | 'pre-restore') => Promise<string>;
  startDemo?: (state: TournamentState, ctx: Ctx, mut: Mutation) => void;
  /** Push a full fresh snapshot (including fresh join links) to every client. */
  resyncAll?: () => void;
  invalidateOperatorSessions?: () => void;
}

export interface DispatchOutcome {
  ok: boolean;
  code?: string;
  error?: string;
  message?: string;
  /**
   * Structured outcome for the requesting client's own toast, in its own
   * language. The plain-text `message` is only sent as an info notify, which
   * clients do not render as a toast -- anything the host must see has to
   * travel here.
   */
  detail?: { imported: number; skipped: number; unreadable: number; folder?: string };
}

export interface ClientIdentity {
  scope: SessionScope;
  actor: string;
}

export function actorLabel(scope: SessionScope, clientLabel: string | null): string {
  const suffix = clientLabel ? ` (${clientLabel})` : '';

  if (scope.role === 'admin') return `Host${suffix}`;

  if (scope.role === 'operator') {
    return scope.fieldId ? `Field ${scope.fieldId} operator${suffix}` : `Operator${suffix}`;
  }

  return `Spectator${suffix}`;
}

function fieldScopeOf(scope: SessionScope): FieldId | null {
  return scope.role === 'operator' ? scope.fieldId : null;
}

function str(payload: CommandPayload, key: string): string {
  const value = payload[key];

  return isString(value) ? value : '';
}

function strOrNull(payload: CommandPayload, key: string): string | null {
  const value = payload[key];

  return isString(value) ? value : null;
}

function num(payload: CommandPayload, key: string): number {
  const value = payload[key];

  return isNumber(value) ? value : 0;
}

function numOrNull(payload: CommandPayload, key: string): number | null {
  const value = payload[key];

  return isNumber(value) ? value : null;
}

function bool(payload: CommandPayload, key: string, fallback = false): boolean {
  const value = payload[key];

  return isBoolean(value) ? value : fallback;
}

function sideOf(payload: CommandPayload, key: string): 'A' | 'B' | null {
  const value = payload[key];

  return value === 'A' || value === 'B' ? value : null;
}

/** The timer patch `match.setTimer` carries; mirrors `matchops.setTimer`. */
type TimerPatch = { mode?: 'down' | 'up'; durationSec?: number };

/** The patch `tournament.update` carries; mirrors `updateTournament`. */
type TournamentPatch = { name?: string; thirdPlaceMatch?: boolean };

/** The box that carries an import result out of the `execute` closure. */
type ImportOutcome = { result: { added: number; skipped: string[] } | null };

function strArray(payload: CommandPayload, key: string): string[] {
  const value = payload[key];

  return Array.isArray(value) ? value.filter(isString) : [];
}

/** The two seated players of a Radball squad, as the validator filed them. */
function playerPair(payload: CommandPayload, key: string): [string, string] | null {
  const value = payload[key];

  if (!Array.isArray(value) || value.length !== 2) return null;
  const first = value[0];
  const second = value[1];

  return isString(first) && isString(second) ? [first, second] : null;
}

/**
 * Read a validated composite field at the shape its catalogue validator built.
 *
 * SAFETY: `payload` is the output of `spec.validate` for this very command, and
 * the catalogue parser built the composite (roster entries, library squads,
 * shelf entries, bracket orders) field by field before handing it on. Primitive
 * reads go through `str`/`num`/`bool` above, which re-verify; this read is only
 * for the shapes no primitive reader can express.
 */
function structured<T>(value: JsonValue | CommandPayload | undefined): T {
  // SAFETY: see the contract above -- the validator built this shape field by
  // field, and the call site names exactly the type its command validated.
  return value as T;
}

function resolveMatchId(state: TournamentState, payload: CommandPayload): string {
  const explicit = str(payload, 'matchId');

  if (explicit) return explicit;
  const fieldId = str(payload, 'fieldId');

  if (!fieldId) throw new EngineError('BAD_REQUEST', 'A match id or field id is required.');
  const field = state.fields[fieldId];

  if (!field || !field.matchId) {
    throw new EngineError('FIELD_BUSY', `${field?.name ?? 'That field'} has no match assigned.`);
  }

  return field.matchId;
}

/**
 * Re-read a match from the state `store.apply` is about to hand to the engine.
 *
 * `requireMatch` already proved the id exists on `store.state`, and `apply`
 * operates on that very object, so the entry cannot have vanished between the
 * check and the call. Going through this helper rather than indexing directly
 * keeps that reasoning written down in one place instead of repeating a bare
 * `liveMatch(s, match.id)` at every call site, and it still refuses loudly if the
 * assumption is ever broken.
 */
function liveMatch(state: TournamentState, matchId: string): Match {
  const match = state.matches[matchId];

  if (!match) throw new EngineError('NOT_FOUND', 'That match is no longer available.');

  return match;
}

/**
 * Refuse a decision match when the competition has no phase to file it under.
 * Typed `never` so it can sit in a `??` chain and still end the expression.
 */
function failPhase(): never {
  throw new EngineError('BAD_REQUEST', 'This competition has no phase yet to file a decision match under.');
}

/** An operator session must own the field the match is sitting on. */
function assertOperatorField(scope: SessionScope, fieldId: FieldId | null): void {
  if (scope.role !== 'operator') return;

  if (fieldId === null) {
    throw new EngineError('FORBIDDEN', 'Assign the match to your field before controlling it.');
  }

  if (fieldId !== scope.fieldId) {
    throw new EngineError('FORBIDDEN', 'This control link belongs to another field.');
  }
}

export async function dispatchCommand(
  deps: DispatchDeps,
  identity: ClientIdentity,
  action: string,
  rawPayload: JsonValue | undefined,
): Promise<DispatchOutcome> {
  if (!isCommandName(action)) {
    return { ok: false, code: 'BAD_REQUEST', error: `Unknown command: ${action}` };
  }

  const name: CommandName = action;
  const spec: CommandSpec = COMMANDS[name];
  const payloadResult = spec.validate(rawPayload);

  if (!payloadResult.ok) {
    return { ok: false, code: 'BAD_REQUEST', error: payloadResult.error };
  }

  const payload = payloadResult.value;
  const scope = identity.scope;

  if (spec.permission === 'admin' && scope.role !== 'admin') {
    return { ok: false, code: 'FORBIDDEN', error: 'Only the host interface can perform this action.' };
  }

  if (spec.permission === 'operator' && scope.role === 'spectator') {
    return {
      ok: false,
      code: 'FORBIDDEN',
      error: 'This is a read-only session. Scan the control QR code to change scores.',
    };
  }

  const { store } = deps;
  const ctx = store.createContext(identity.actor, scope.role, fieldScopeOf(scope));
  // Validation must see matches in parked runs too; the engine still receives
  // the focused (or routed) state from `execute`.
  const parkedMatches: Record<string, Match> = {};
  const parkedParticipants: Record<string, Participant> = {};

  for (const run of Object.values(store.state.fieldRuns ?? {})) {
    if (!run) continue;
    Object.assign(parkedMatches, run.matches);
    Object.assign(parkedParticipants, run.participants);
  }

  const state: TournamentState = {
    ...store.state,
    matches: { ...parkedMatches, ...store.state.matches },
    participants: { ...parkedParticipants, ...store.state.participants },
  };

  // Whole-state commands must not be swapped into a background run.
  const DIRECT_COMMANDS = new Set([
    'tournament.create', 'tournament.reset', 'system.demo', 'system.backup', 'system.restore',
    'setup.import', 'setup.importFolder', 'run.assignToField', 'run.activateField', 'run.clearField',
  ]);

  const fieldForCommand = (matchId: string | null): FieldId | null => {
    if (DIRECT_COMMANDS.has(name)) return null;
    const fallback = store.state.activeFieldId;
    let candidate: FieldId | null = null;

    if (scope.fieldId) candidate = scope.fieldId;
    else if (isString(payload.fieldId) && store.state.fields[payload.fieldId]) candidate = payload.fieldId;
    else if (matchId) {
      if (store.state.matches[matchId]) candidate = fallback;
      else {
        for (const [fieldId, run] of Object.entries(store.state.fieldRuns ?? {})) {
          if (run?.matches[matchId]) {
            candidate = fieldId;
            break;
          }
        }
      }
    } else candidate = fallback;

    // A field only has its own tournament when a run is parked there. Without
    // one, the command belongs to the live/focused state.
    if (candidate && store.state.fieldRuns?.[candidate]) return candidate;

    return fallback;
  };

  const execute = (operation: (s: TournamentState, c: Ctx, m: Mutation) => void, matchId: string | null = null): void => {
    const fieldId = fieldForCommand(matchId ?? (isString(payload.matchId) ? payload.matchId : null));

    if (!fieldId) store.apply(operation, ctx);
    else store.applyForField(fieldId, operation, ctx);
  };

  try {
    switch (name) {
      /* ---------------- scoring ---------------- */
      case 'match.score': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          updateScore(
            s,
            liveMatch(s, match.id),
            sideOf(payload, 'side') ?? 'A',
            num(payload, 'delta'),
            c,
            m,
            strOrNull(payload, 'note'),
          );
        });
        break;
      }

      case 'match.undo': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          undoScore(s, liveMatch(s, match.id), c, m);
        });
        break;
      }

      case 'match.redo': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          redoScore(s, liveMatch(s, match.id), c, m);
        });
        break;
      }

      case 'match.correct': {
        const match = requireMatch(state, str(payload, 'matchId'));
        execute((s, c, m) => {
          correctScore(
            s,
            liveMatch(s, match.id),
            num(payload, 'scoreA'),
            num(payload, 'scoreB'),
            c,
            m,
            strOrNull(payload, 'note'),
          );
        });
        break;
      }

      case 'match.setTimer': {
        const match = requireMatch(state, str(payload, 'matchId'));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          const timer: TimerPatch = {};
          const mode = payload.mode;

          if (mode === 'down' || mode === 'up') timer.mode = mode;

          if (payload.durationSec !== undefined) timer.durationSec = num(payload, 'durationSec');
          setTimer(s, match.id, timer, m, c.now);
        });
        break;
      }

      case 'match.start': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId ?? strOrNull(payload, 'fieldId'));
        execute((s, c, m) => {
          startMatch(s, match.id, strOrNull(payload, 'fieldId') ?? undefined, c, m);
        });
        break;
      }

      case 'match.pause': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          pauseMatch(s, match.id, c, m);
        });
        break;
      }

      case 'match.resume': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          resumeMatch(s, match.id, c, m);
        });
        break;
      }

      case 'match.startSecondHalf': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          startSecondHalf(s, match.id, c, m);
        });
        break;
      }

      case 'match.endPause': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          endPause(s, match.id, c, m);
        });
        break;
      }

      case 'match.endHalf': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          endHalf(s, match.id, c, m);
        });
        break;
      }

      case 'match.swapSides': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, _c, m) => {
          swapSides(s, match.id, m);
        });
        break;
      }

      case 'break.toggle': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          toggleBreak(s, match.id, c, m);
        });
        break;
      }

      case 'break.setTime': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          setBreakTime(s, match.id, num(payload, 'remainingSec'), c, m);
        });
        break;
      }

      case 'match.reset': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          resetMatch(s, match.id, c, m);
        });
        break;
      }

      case 'match.finish': {
        const match = requireMatch(state, resolveMatchId(state, payload));
        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          finishMatch(
            s,
            {
              matchId: match.id,
              winner: sideOf(payload, 'winner'),
              force: bool(payload, 'force'),
            },
            c,
            m,
          );
        });
        break;
      }

      case 'match.cancel': {
        const match = requireMatch(state, str(payload, 'matchId'));
        execute((s, c, m) => {
          cancelMatch(s, match.id, c, m);
        });
        break;
      }

      case 'match.assign': {
        execute((s, c, m) => {
          assignMatchToField(s, str(payload, 'matchId'), str(payload, 'fieldId'), c, m);
        });
        break;
      }

      case 'match.unassign': {
        execute((s, c, m) => {
          unassignField(s, str(payload, 'fieldId'), c, m);
        });
        break;
      }

      case 'match.swapFields': {
        execute((s, _c, m) => {
          swapFields(s, m, str(payload, 'fieldA'), str(payload, 'fieldB'));
        });
        break;
      }

      case 'match.autoAssign': {
        execute((s, c, m) => {
          autoAssign(s, c, m);
        });
        break;
      }

      case 'match.setParticipants': {
        execute((s, c, m) => {
          setMatchParticipants(
            s,
            str(payload, 'matchId'),
            strOrNull(payload, 'participantAId'),
            strOrNull(payload, 'participantBId'),
            c,
            m,
          );
        });
        break;
      }

      case 'match.ready': {
        execute((s, _c, m) => {
          setMatchReady(s, str(payload, 'matchId'), bool(payload, 'ready', true), m);
        });
        break;
      }

      case 'match.reorder': {
        execute((s, _c, m) => {
          reorderQueue(s, strArray(payload, 'matchIds'), m);
        });
        break;
      }

      /* ---------------- the manual schedule ---------------- */
      // Adding, removing and renaming fixtures is what makes the manual format
      // editable while the event runs. Each engine function refuses the derived
      // formats itself, so a bracket can never grow a hand-written match.
      case 'match.add': {
        execute((s, c, m) => {
          addManualMatch(
            s,
            {
              participantAId: str(payload, 'participantAId'),
              participantBId: str(payload, 'participantBId'),
              roundName: strOrNull(payload, 'roundName'),
              fieldId: strOrNull(payload, 'fieldId'),
            },
            c,
            m,
          );
        });
        break;
      }

      case 'match.remove': {
        // A manual schedule shortens its fixture list; a custom tournament can
        // drop a single authored game that has not started yet. Both funnel
        // through the same command.
        execute((s, c, m) => {
          const matchId = str(payload, 'matchId');

          if (store.state.tournament?.format === 'custom-tournament') {
            removeCustomGame(s, matchId, c, m);
          } else {
            removeManualMatch(s, matchId, c, m);
          }
        });
        break;
      }

      case 'match.setRoundName': {
        execute((s, c, m) => {
          setManualMatchRoundName(s, str(payload, 'matchId'), str(payload, 'roundName'), c, m);
        });
        break;
      }

      case 'custom.tieBreak': {
        execute((s, c, m) => {
          resolveCustomTieBreak(
            s,
            {
              groupId: str(payload, 'groupId'),
              winnerId: str(payload, 'winnerId'),
              loserId: str(payload, 'loserId'),
            },
            c,
            m,
          );
        });
        break;
      }

      case 'standings.order': {
        execute((s, c, m) => {
          setGroupOrder(
            s,
            {
              groupId: str(payload, 'groupId'),
              teamIds: Array.isArray(payload.teamIds) ? strArray(payload, 'teamIds') : null,
            },
            c,
            m,
          );
        });
        break;
      }

      case 'match.recordShootout': {
        const match = requireMatch(state, resolveMatchId(state, payload));

        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          recordShootout(s, match.id, c, m);
        });
        break;
      }

      case 'match.shootoutDecision': {
        const match = requireMatch(state, resolveMatchId(state, payload));

        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          // SAFETY: the command validator already refused any winner but A or B.
          recordShootoutDecision(s, match.id, payload.winner as 'A' | 'B', c, m);
        });
        break;
      }

      case 'match.startOvertime': {
        const match = requireMatch(state, resolveMatchId(state, payload));

        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          startOvertime(s, match.id, c, m);
        });
        break;
      }

      case 'match.recordOvertime':
      case 'custom.placementOvertime': {
        const match = requireMatch(state, resolveMatchId(state, payload));

        assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          recordCustomPlacementOvertime(
            s,
            {
              matchId: match.id,
              extraA: num(payload, 'extraA'),
              extraB: num(payload, 'extraB'),
            },
            c,
            m,
          );
        });
        break;
      }

      /* ---------------- fields ---------------- */
      case 'field.claim':
      case 'field.release': {
        const fieldId = str(payload, 'fieldId');

        if (scope.role === 'operator' && scope.fieldId !== fieldId) {
          return { ok: false, code: 'FORBIDDEN', error: 'This link can only act on its own field.' };
        }

        execute((s, c, m) => {
          if (name === 'field.claim') claimField(s, fieldId, bool(payload, 'force'), c, m);
          else releaseFieldClaim(s, fieldId, bool(payload, 'force'), c, m);
        });
        break;
      }

      case 'field.rename': {
        execute((s, _c, m) => {
          const fieldId = str(payload, 'fieldId');
          const field = s.fields[fieldId];

          if (!field) throw new EngineError('FIELD_NOT_FOUND', 'That field does not exist.');
          field.name = str(payload, 'name');
          const index = Number(fieldId) - 1;

          if (index >= 0 && index < s.settings.fieldNames.length) {
            s.settings.fieldNames[index] = str(payload, 'name');
          }

          m.fields.add(fieldId);
          m.settings = true;
          m.urgency = 'immediate';
        });
        break;
      }

      case 'field.remove': {
        execute((s, _c, m) => {
          removeField(s, str(payload, 'fieldId'), m);
        });
        // The token belongs to the field, not to the position: a phone that was
        // opened for field 3 keeps controlling it when it becomes field 2, and
        // the removed field's token goes away with it. Runs after the apply, so
        // a refused removal leaves the tokens alone.
        deps.access.removeFieldToken(str(payload, 'fieldId'));
        break;
      }

      /* ---------------- participants ---------------- */
      case 'participant.add': {
        execute((s, c, m) => {
          addParticipant(
            s,
            {
              name: str(payload, 'name'),
              team: strOrNull(payload, 'team'),
              seed: numOrNull(payload, 'seed'),
              checkedIn: bool(payload, 'checkedIn', true),
              fieldId: strOrNull(payload, 'fieldId'),
              // The validator parsed both of these; dropping them here would
              // make every Radball add fail its two-players rule and lose the
              // crest on every other format.
              players: playerPair(payload, 'players'),
              logo: strOrNull(payload, 'logo'),
            },
            c,
            m,
          );
        });
        break;
      }

      case 'participant.update': {
        execute((s, c, m) => {
          const patch: CommandPayload = { ...payload };
          delete patch.id;
          updateParticipant(s, str(payload, 'id'), patch, c, m);
        });
        break;
      }

      case 'participant.remove': {
        execute((s, c, m) => {
          removeParticipant(s, str(payload, 'id'), c, m);
        });
        break;
      }

      case 'participant.reorder': {
        execute((s, _c, m) => {
          reorderParticipants(s, strArray(payload, 'ids'), m);
        });
        break;
      }

      case 'participant.import': {
        const mode = payload.mode === 'replace' ? 'replace' : 'append';
        execute((s, c, m) => {
          if (mode === 'replace') {
            for (const id of [...s.participantOrder]) removeParticipant(s, id, c, m);
          }

          for (const raw of structured<ParticipantInput[]>(payload.participants)) addParticipant(s, raw, c, m);
        });
        break;
      }

      /* ---------------- team library ---------------- */
      case 'team.add': {
        execute((s, c, m) => {
          addLibraryTeam(s, structured<LibraryTeamInput>(payload), c, m);
        });
        break;
      }

      case 'team.update': {
        const id = str(payload, 'id');
        const team = structured<LibraryTeamInput>(payload.team);
        execute((s, c, m) => {
          updateLibraryTeam(s, id, team, c, m);
        });
        break;
      }

      case 'team.remove': {
        execute((s, _c, m) => {
          removeLibraryTeam(s, str(payload, 'id'), m);
        });
        break;
      }

      case 'team.reorder': {
        execute((s, _c, m) => {
          reorderLibraryTeams(s, strArray(payload, 'ids'), m);
        });
        break;
      }

      case 'team.import': {
        const teams = structured<LibraryTeamInput[]>(payload.teams);
        const mode = payload.mode === 'replace' ? 'replace' : 'append';
        const outcome: ImportOutcome = { result: null };
        execute((s, c, m) => {
          outcome.result = importLibraryTeams(s, teams, mode, c, m);
        });

        if (outcome.result && outcome.result.skipped.length > 0) {
          return {
            ok: true,
            message: `Imported ${outcome.result.added} teams, skipped ${outcome.result.skipped.length}.`,
          };
        }

        break;
      }

      /* ---------------- saved setups ---------------- */
      case 'setup.save': {
        const input: SaveTournamentSetupInput = {
          id: strOrNull(payload, 'id'),
          name: strOrNull(payload, 'name'),
          setup: structured<SaveTournamentSetupInput['setup']>(payload.setup),
          category: payload.category === 'finished' ? 'finished' : 'saved',
        };

        execute((s, c, m) => {
          saveTournamentSetup(s, input, c, m);
        });
        break;
      }

      case 'setup.finish': {
        execute((s, c, m) => {
          fileFinishedTournament(s, c, m);
        });
        break;
      }

      case 'run.assignToField': {
        const fieldId = str(payload, 'fieldId');

        execute((s, _c, m) => {
          parkFieldRun(s, fieldId, m, Date.now());
        });
        break;
      }

      case 'run.activateField': {
        const fieldId = str(payload, 'fieldId');

        execute((s, _c, m) => {
          activateFieldRun(s, fieldId, m, Date.now());
        });
        break;
      }

      case 'run.clearField': {
        const fieldId = str(payload, 'fieldId');

        execute((s, _c, m) => {
          clearFieldRun(s, fieldId, m);
        });
        break;
      }

      case 'setup.rename': {
        const id = str(payload, 'id');
        const name = str(payload, 'name');
        execute((s, c, m) => {
          renameTournamentSetup(s, id, name, c, m);
        });
        break;
      }

      case 'setup.remove': {
        const id = str(payload, 'id');
        execute((s, _c, m) => {
          removeTournamentSetup(s, id, m);
        });
        break;
      }

      case 'setup.import': {
        const entries = structured<ImportSetupEntry[]>(payload.entries);
        execute((s, c, m) => {
          importTournamentSetups(s, entries, c, m);
        });
        break;
      }

      case 'setup.importFolder': {
        // The mirror folder the store keeps under `<dataDir>/setups`, plus any
        // portable file the host copied in from another PC. One apply files
        // everything; each file whose entry landed (or already sat) on the
        // shelf is then consumed, so the folder returns to being the plain
        // mirror of the shelf. Anything unreadable stays for the host to look
        // at, and a shelf that could not take a single entry consumes nothing.
        const folder = join(store.dataDir, SETUP_FOLDER);
        const found = await readSetupFiles(store.dataDir);

        if (found.files.length === 0) {
          return {
            ok: true,
            message:
              found.unreadable > 0
                ? `No usable setup files in ${folder} (${found.unreadable} unreadable).`
                : `No setup files found in ${folder}.`,
            detail: { imported: 0, skipped: 0, unreadable: found.unreadable, folder },
          };
        }

        const outcome = { added: 0, skipped: 0 };
        execute((s, c, m) => {
          const result = importTournamentSetups(
            s,
            found.files.map((file) => file.entry),
            c,
            m,
          );

          outcome.added = result.added;
          outcome.skipped = result.skipped;
        });
        const parts: string[] = [];

        if (outcome.added > 0) {
          // Identity check against own properties: an entry id from a file is
          // client-shaped input, and `shelf[id]` must not resolve through the
          // prototype chain.
          const shelf = store.state.savedTournaments.entries;
          await removeSetupFiles(
            found.files
              .filter(
                (file) =>
                  isString(file.entry.id) &&
                  Object.prototype.hasOwnProperty.call(shelf, file.entry.id),
              )
              .map((file) => file.path),
          );
          parts.push(`Imported ${outcome.added} setup${outcome.added === 1 ? '' : 's'} from ${folder}.`);
        } else {
          parts.push(`Nothing new to import from ${folder}.`);
        }

        if (outcome.skipped > 0) parts.push(`Skipped ${outcome.skipped}.`);

        if (found.unreadable > 0) {
          parts.push(`${found.unreadable} unreadable file${found.unreadable === 1 ? '' : 's'} left as is.`);
        }

        return {
          ok: true,
          message: parts.join(' '),
          detail: {
            imported: outcome.added,
            skipped: outcome.skipped,
            unreadable: found.unreadable,
            folder,
          },
        };
      }

      /* ---------------- tournament / bracket ---------------- */
      case 'tournament.create': {
        if (state.tournament && payload.confirmReplace !== true) {
          return {
            ok: false,
            code: 'CONFLICT',
            error: `Tournament "${state.tournament.name}" is already loaded. Confirm replacement before creating another.`,
          };
        }

        const expectedTournamentId = strOrNull(payload, 'expectedTournamentId');

        if (!state.tournament && expectedTournamentId) {
          return {
            ok: false,
            code: 'CONFLICT',
            error: 'The tournament that was being replaced is no longer loaded. Review the current state and try again.',
          };
        }

        if (state.tournament && expectedTournamentId !== state.tournament.id) {
          return {
            ok: false,
            code: 'CONFLICT',
            error: 'The loaded tournament changed while replacement was being confirmed. Review the current event and try again.',
          };
        }

        // Fields belong to the host, not to the tournament being loaded. A
        // setup may only name existing fields; it can never redefine them.
        const chosenFields = Array.isArray(payload.fieldIds) ? strArray(payload, 'fieldIds') : [];
        const missingField = chosenFields.find((id) => !state.fields[id]);

        if (missingField) {
          return {
            ok: false,
            code: 'FIELD_NOT_FOUND',
            error: `Field ${missingField} does not exist. Add it on the host dashboard first.`,
          };
        }

        const fieldsToPlay = chosenFields.length ? chosenFields : Object.keys(state.fields);

        const previousTournament = state.tournament;

        const previousFields = previousTournament?.fieldIds?.length
          ? previousTournament.fieldIds
          : Object.keys(state.fields);

        const requestedSettings = payload.settings;
        let settings: Record<string, JsonValue> | null = null;

        if (isRecord(requestedSettings)) {
          const allowed = new Set([
            'tournamentName',
            'defaultMatchDurationSec',
            'breakDurationSec',
            'scoringIncrements',
            'autoLoadNext',
            'autoAssignNext',
            'allowDraws',
          ]);

          const unsupported = Object.keys(requestedSettings).find((key) => !allowed.has(key));

          if (unsupported) {
            return { ok: false, code: 'BAD_REQUEST', error: `Setting ${unsupported} cannot be changed while creating a tournament` };
          }

          const validated = validateSettingsPatch(requestedSettings, state.settings);

          if (!validated.ok) return { ok: false, code: 'BAD_REQUEST', error: validated.error };
          settings = validated.value;
        }

        execute((s, c, m) => {
          // Loading onto some fields must not stop the tournaments already
          // running on the others. Park the live one under all of its fields.
          if (previousTournament && previousFields.length > 0) {
            const parked = parkLiveEverywhere(s, previousFields[0] ?? '1', c.now);

            for (const fieldId of previousFields) s.fieldRuns[fieldId] = parked;
          }

          createTournament(
            s,
            {
              name: str(payload, 'name'),
              // The allow-list in the shared validator is the authority; this
              // cast only carries the value it already checked.
              format: structured<TournamentFormat>(payload.format),
              participants: structured<ParticipantInput[]>(payload.participants),
              thirdPlaceMatch: bool(payload, 'thirdPlaceMatch', true),
              seeded: bool(payload, 'seeded', true),
              seedValue: numOrNull(payload, 'seedValue'),
              settings,
              generateBracketNow: bool(payload, 'generateBracket', true),
              fieldsToPlay: Array.isArray(payload.fieldIds) ? strArray(payload, 'fieldIds') : undefined,
              manualOrder: structured<(number | null)[] | undefined>(payload.manualOrder),
              manualMatches: structured<CreateTournamentInput['manualMatches']>(payload.manualMatches) ?? null,
              sideChange: bool(payload, 'sideChange', false),
              radball: structured<CreateTournamentInput['radball']>(payload.radball) ?? null,
              custom: structured<CreateTournamentInput['custom']>(payload.custom) ?? null,
              sourceSetup: structured<CreateTournamentInput['sourceSetup']>(payload.sourceSetup) ?? null,
            },
            c,
            m,
          );
          // Register the new event under every field it plays on, so commands
          // from any of those fields reach this run.
          const newRun = parkLiveEverywhere(s, fieldsToPlay[0] ?? '1', c.now);

          for (const fieldId of fieldsToPlay) s.fieldRuns[fieldId] = newRun;
          // A parked run that needed one of these fields cannot function any
          // more once a different event owns it -- remove all of its copies.
          removeRunsNeedingFields(s, fieldsToPlay, m);
          s.activeFieldId = fieldsToPlay[0] ?? '1';
          m.fieldRuns = true;
        });
        deps.access.rotateOperatorTokens(Object.keys(store.state.fields));
        deps.invalidateOperatorSessions?.();
        deps.resyncAll?.();
        break;
      }

      case 'tournament.update': {
        execute((s, _c, m) => {
          const patch: TournamentPatch = {};

          if (payload.name !== undefined) patch.name = str(payload, 'name');

          if (payload.thirdPlaceMatch !== undefined) patch.thirdPlaceMatch = bool(payload, 'thirdPlaceMatch');
          updateTournament(s, patch, m);
        });
        break;
      }

      case 'tournament.reset': {
        execute((s, c, m) => {
          resetTournament(s, c, m);
        });
        break;
      }

      case 'tournament.complete': {
        execute((s, _c, m) => {
          if (!s.tournament) throw new EngineError('NO_TOURNAMENT', 'No tournament is loaded.');

          // Completing over an unresolved tie would publish a results sheet
          // with no champion -- and the next result change would flip the
          // status right back to RUNNING, oscillating on every screen. The
          // ties are the one thing the host must answer first.
          if (s.radball) {
            const openTies = s.radball.phaseOrder.some((phaseId) => pendingDecisions(s, phaseId).length > 0);

            if (openTies) {
              throw new EngineError(
                'INVALID_STATE',
                'There are unresolved tie decisions. Decide them before completing the tournament.',
              );
            }
          }

          if (pendingCustomTies(s).length > 0) {
            throw new EngineError(
              'INVALID_STATE',
              'There are unresolved 4-metre shootouts. Decide them before completing the tournament.',
            );
          }

          s.tournament.status = 'COMPLETED';
          s.tournament.completedAt = Date.now();
          m.tournament = true;
          m.urgency = 'immediate';
        });
        break;
      }

      case 'bracket.generate': {
        execute((s, c, m) => {
          generateBracketForTournament(
            s,
            {
              seeded: bool(payload, 'seeded', true),
              seedValue: numOrNull(payload, 'seedValue'),
              thirdPlaceMatch: bool(payload, 'thirdPlaceMatch', true),
              order: structured<(string | null)[] | null>(payload.order ?? null),
            },
            c,
            m,
          );
        });
        break;
      }

      case 'bracket.setSlot': {
        execute((s, c, m) => {
          setBracketSlot(
            s,
            str(payload, 'matchId'),
            sideOf(payload, 'slot') ?? 'A',
            strOrNull(payload, 'participantId'),
            c,
            m,
          );
        });
        break;
      }

      /* ---------------- radball competition ---------------- */
      case 'radball.shootoutRecord': {
        const match = requireMatch(state, str(payload, 'matchId'));

        // A field operator may only drive the shootout of the match on their
        // own field; admins may act from anywhere.
        if (scope.role === 'operator') assertOperatorField(scope, match.fieldId);
        execute((s, c, m) => {
          recordShootoutAttempt(
            s,
            match.id,
            sideOf(payload, 'side') ?? 'A',
            num(payload, 'shooter'),
            bool(payload, 'hit'),
            c,
            m,
          );
        });
        break;
      }

      case 'radball.shootoutReset': {
        execute((s, c, m) => {
          resetShootout(s, str(payload, 'matchId'), c, m);
        });
        break;
      }

      case 'radball.decisionCreate': {
        execute((s, c, m) => {
          const tournament = s.tournament;
          const competition = s.radball;

          if (!tournament || !competition) {
            throw new EngineError('NO_TOURNAMENT', 'No Radball competition is loaded.');
          }

          const phaseId = strOrNull(payload, 'phaseId') ?? competition.phaseOrder[competition.phaseOrder.length - 1] ??
            // A competition with an empty phase order has nothing to attach a
            // decision match to; refusing beats writing an unroutable match.
            failPhase();

          const groupId = strOrNull(payload, 'groupId');

          const match = createDecisionMatch(
            s,
            {
              phaseId,
              groupId,
              teamAId: str(payload, 'teamAId'),
              teamBId: str(payload, 'teamBId'),
              reason: str(payload, 'reason'),
            },
            c,
            m,
          );

          void match;
        });
        break;
      }

      case 'radball.qualify': {
        execute((s, c, m) => {
          runQualification(s, c, m, strOrNull(payload, 'phaseId') ?? undefined);
        });
        break;
      }

      case 'radball.finalPhase': {
        execute((s, c, m) => {
          generateFinalPhase(s, c, m, {
            order: structured<RadballFinalKey[] | null>(payload.order ?? null),
            confirm: bool(payload, 'confirm'),
          });
        });
        break;
      }

      case 'radball.finalOrder': {
        execute((s, _c, m) => {
          setFinalPhaseOrder(s, structured<RadballFinalKey[] | null>(payload.order) ?? [], m);
        });
        break;
      }

      /* ---------------- settings / system ---------------- */
      case 'settings.update': {
        const validated = validateSettingsPatch(
          structured<Record<string, JsonValue>>(payload.patch),
          state.settings,
        );

        if (!validated.ok) return { ok: false, code: 'BAD_REQUEST', error: validated.error };
        const patch = { ...validated.value };
        const pin = patch.operatorPin;

        if (pin !== undefined) {
          patch.operatorPinSet = pin !== null && pin !== '';
        }

        delete patch.operatorPin;
        execute((s, _c, m) => {
          const names = patch.fieldNames;
          delete patch.fieldNames;
          Object.assign(s.settings, patch);

          if (names) {
            // Adding/removing/renaming fields in one step; refuses to drop a
            // field that still has a match on it.
            setFieldNames(s, names, m);
            deps.access.ensureTokens(Object.keys(s.fields));
          } else {
            for (const id of Object.keys(s.fields)) {
              const index = Number(id) - 1;
              const field = s.fields[id];
              const name = s.settings.fieldNames[index];

              if (field && index >= 0 && name !== undefined) {
                field.name = name;
              }

              m.fields.add(id);
            }
          }

          m.settings = true;
          m.urgency = 'immediate';
        });

        // The PIN write lands only after the apply succeeded: if the engine
        // refused the patch (e.g. FIELD_BUSY), the settings rolled back and
        // the PIN must not have changed either.
        if (pin !== undefined) await deps.access.setPin(pin);
        break;
      }

      /**
       * Switch a display. It writes the settings slice because that is what
       * every screen already follows -- one value, one delta, and the TV
       * repaints without a second channel to keep in sync. A `target` field id
       * switches that field's own display; no target switches the combined
       * display. An operator may only switch their own field (or the combined
       * display, for backwards compatibility); switching another field's TV is
       * the host's job.
       */
      case 'display.setScreen': {
        const rawTarget = strOrNull(payload, 'target');

        // `infos` is the information wall: a display of its own beside the
        // fields, kept in the same map. A field operator's token names a field,
        // so the scope check below refuses the wall without a second rule.
        const target: FieldId | typeof INFOS_TARGET | null =
          rawTarget === INFOS_TARGET ? INFOS_TARGET : isFieldId(rawTarget) ? rawTarget : null;

        if (target !== null && scope.role === 'operator' && scope.fieldId !== target) {
          return { ok: false, code: 'FORBIDDEN', error: 'This control link can only switch its own field display.' };
        }

        if (target !== null && target !== INFOS_TARGET && !store.state.fields[target]) {
          return { ok: false, code: 'FIELD_NOT_FOUND', error: 'That field does not exist.' };
        }

        execute((s, _c, m) => {
          const screen = isDisplayScreen(payload.screen) ? payload.screen : 'scores';

          if (target === null) {
            s.settings.displayScreen = screen;

            if (payload.message !== undefined) {
              s.settings.displayMessage = strOrNull(payload, 'message');
            }
          } else {
            if (!isRecord(s.settings.displayScreens)) {
              s.settings.displayScreens = {};
            }

            s.settings.displayScreens[target] = screen;

            if (payload.message !== undefined) {
              if (!isRecord(s.settings.displayMessages)) {
                s.settings.displayMessages = {};
              }

              s.settings.displayMessages[target] = strOrNull(payload, 'message');
            }
          }

          m.settings = true;
          m.urgency = 'immediate';
        });
        break;
      }

      /**
       * Switch the look of the hall's clock screens. A hall-wide setting, but
       * an operator may change it just like the screen it belongs to; the
       * permission lives in the command catalogue.
       */
      case 'display.setClockStyle': {
        const style = isClockStyle(payload.style) ? payload.style : 'classic';

        execute((s, _c, m) => {
          s.settings.clockStyle = style;
          m.settings = true;
          m.urgency = 'immediate';
        });
        break;
      }

      /**
       * Switch what the public spectator site shows. It is a global, admin-only
       * choice stored beside the hall's display setting but never read by the
       * hall's own DisplayPage -- so a hall on "clock" can still publish "scores".
       */
      case 'display.setPublicScreen': {
        const screen = isPublicDisplayScreen(payload.screen) ? payload.screen : 'scores';

        execute((s, _c, m) => {
          s.settings.publicDisplayScreen = screen;
          m.settings = true;
          m.urgency = 'immediate';
        });
        break;
      }

      case 'system.backup':
      case 'system.backupNow': {
        if (!deps.createBackupFile) {
          throw new EngineError('INTERNAL', 'Backups are not available in this build.');
        }

        const file = await deps.createBackupFile('manual');

        return { ok: true, message: `Backup written to ${file}` };
      }

      case 'system.demo': {
        if (!deps.startDemo) {
          throw new EngineError('INTERNAL', 'Demo mode is not available in this build.');
        }

        execute((s, c, m) => {
          deps.startDemo?.(s, c, m);
          m.urgency = 'immediate';
        });
        deps.access.rotateOperatorTokens(Object.keys(store.state.fields));
        deps.invalidateOperatorSessions?.();
        deps.resyncAll?.();
        break;
      }

      case 'device.identify':
      case 'client.ping': {
        return { ok: true };
      }

      default: {
        return { ok: false, code: 'BAD_REQUEST', error: `Unhandled command: ${String(name)}` };
      }
    }

    return { ok: true };
  } catch (error) {
    if (error instanceof EngineError) {
      return { ok: false, code: error.code, error: error.message };
    }

    // eslint-disable-next-line no-console
    console.error('[dispatch] unexpected failure', error);

    // Only an EngineError carries a wire-safe code; everything else is generic.
    return { ok: false, code: 'INTERNAL', error: 'The server could not complete that action.' };
  }
}
