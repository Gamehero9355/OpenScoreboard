/**
 * Bridge between the reduced public wire model and the components the local
 * spectator pages already use. The public model never carries internal slices;
 * this module fills them with inert defaults so existing presentational
 * components can render the same numbers without knowing where they came from.
 *
 * Nothing here opens a connection or issues a command.
 */
import type {
  CustomGroup,
  CustomTournamentState,
  FieldId,
  FieldState,
  Match,
  Participant,
  RadballCompetition,
  RadballGroup,
  RadballPhase,
  Settings,
  SlotSource,
  TeamLibrary,
  SavedTournamentLibrary,
  Tournament,
  TournamentState,
  RadballFinalKey,
} from '../../shared/types';
import {
  DEFAULT_DISPLAY_FONT_SCALE_PCT,
  defaultRadballConfig,
  isDisplayScreen,
  isFieldId,
  isPublicDisplayScreen,
} from '../../shared/types';
import type {
  PublicChanges,
  PublicField,
  PublicGroupMeta,
  PublicMatch,
  PublicParticipant,
  PublicSnapshotState,
  PublicStandings,
  Upserts,
} from '../../shared/publicSync';

const DEFAULT_SETTINGS: Settings = {
  tournamentName: 'Tournament',
  language: 'en',
  theme: 'dark',
  primaryColor: '#2f6fe4',
  accentColor: '#f1c21b',
  logoDataUrl: null,
  showSponsorBar: true,
  invertDisplayColors: false,
  displayScreen: 'scores',
  publicDisplayScreen: 'scores',
  displayScreens: {},
  displayMessages: {},
  displayMessage: null,
  clockStyle: 'classic',
  displayFontScalePct: DEFAULT_DISPLAY_FONT_SCALE_PCT,
  defaultMatchDurationSec: 180,
  breakDurationSec: 120,
  scoringIncrements: [1, 2, 3],
  winCondition: 'manual',
  maxScore: null,
  allowDraws: false,
  timerMode: 'down',
  fieldNames: [],
  autoLoadNext: false,
  autoAssignNext: false,
  operatorPinSet: false,
  port: 0,
  advertisedHost: null,
  autoBackupEnabled: false,
  autoBackupIntervalMin: 0,
};

function slotOf(participantId: string | null): SlotSource {
  return participantId ? { kind: 'participant', participantId } : { kind: 'bye' };
}

function matchFromPublic(value: PublicMatch): Match {
  const timer = value.timer;
  // A score is the only proof a fixture was played in the public projection;
  // `isRealMatch` in shared/matchUtils uses the same convention.
  const played = value.scoreA > 0 || value.scoreB > 0 || value.state === 'FINISHED';

  return {
    id: value.id,
    tournamentId: value.tournamentId,
    round: value.round,
    roundName: value.roundName,
    position: value.position,
    bracketSlot: value.position,
    bracket: value.bracket,
    isThirdPlace: value.radball?.finalKey === 'THIRD_PLACE',
    isGrandFinal: value.radball?.finalKey === 'FINAL',
    slotA: slotOf(value.participantAId),
    slotB: slotOf(value.participantBId),
    participantAId: value.participantAId,
    participantBId: value.participantBId,
    scoreA: value.scoreA,
    scoreB: value.scoreB,
    state: value.state,
    fieldId: value.fieldId,
    winnerId: value.winnerId,
    loserId: value.winnerId === value.participantAId ? value.participantBId : value.participantAId,
    startedAt: value.startedAt,
    finishedAt: value.finishedAt,
    halftimeScore: value.halftimeScore,
    overtime: null,
    shootoutDecision: null,
    timer: {
      mode: timer.mode,
      durationSec: timer.periodDurationSec * timer.periodCount,
      periodCount: timer.periodCount,
      period: timer.period,
      periodDurationSec: timer.periodDurationSec,
      periodStartElapsedMs: timer.periodStartElapsedMs,
      elapsedMs: timer.elapsedMs,
      running: timer.running,
      anchorAt: timer.anchorAt,
      expired: timer.expired,
      breakEndsAt: timer.breakEndsAt,
      breakRemainingMs: timer.breakRemainingMs,
    },
    nextWinMatchId: null,
    nextWinSlot: null,
    nextLoseMatchId: null,
    nextLoseSlot: null,
    history: played
      ? [
          {
            id: `${value.id}:public`,
            ts: value.startedAt ?? value.finishedAt ?? 0,
            participantId: null,
            delta: value.scoreA + value.scoreB,
            kind: 'auto',
            actor: 'public',
            fieldId: value.fieldId,
            prevA: 0,
            prevB: 0,
            nextA: value.scoreA,
            nextB: value.scoreB,
            note: null,
          },
        ]
      : [],
    redoStack: [],
    locked: false,
    note: null,
    radball: value.radball
      ? {
          phaseId: value.radball.phaseId ?? '',
          groupId: value.radball.groupId,
          kind: 'group',
          matchType: null,
          // SAFETY: the public validator restricts this string to the
          // RadballFinalKey vocabulary before it reaches this client.
          finalKey: value.radball.finalKey as RadballFinalKey | null,
          semiNumber: null,
          dependsOn: 'none',
          requiresWinner: false,
          decisionReason: null,
          sideChange: false,
          neutralBall: false,
          shootout: value.shootout
            ? {
                attemptsPerTeam: value.shootout.attempts,
                attempts: [],
                decided: value.shootout.decided,
                winnerId: value.shootout.winnerId,
                startedAt: null,
                finishedAt: null,
              }
            : null,
        }
      : null,
    custom: value.custom
      ? {
          groupId: value.custom.groupId,
          places: value.custom.places,
          sideChange: false,
          sidesSwapped: false,
        }
      : null,
  };
}

function participantFromPublic(value: PublicParticipant): Participant {
  return {
    id: value.id,
    name: value.name,
    team: value.team,
    logo: value.logo,
    seed: value.seed,
    checkedIn: true,
    createdAt: 0,
    fieldId: isFieldId(value.fieldId) ? value.fieldId : null,
    players: null,
  };
}

function fieldFromPublic(value: PublicField, matches: PublicMatch[]): FieldState {
  const active = matches.find((match) => match.fieldId === value.id && match.state === 'RUNNING');
  const assigned = active ?? matches.find((match) => match.fieldId === value.id && match.state !== 'FINISHED');

  return {
    id: value.id,
    name: value.name,
    matchId: assigned?.id ?? null,
    controlledBy: null,
    controlledSince: null,
  };
}

function settingsFromPublic(snapshot: PublicSnapshotState): Settings {
  const source = snapshot.settings;
  const firstMatch = snapshot.matches[0];

  const duration = firstMatch?.timer.periodDurationSec
    ? firstMatch.timer.periodDurationSec * firstMatch.timer.periodCount
    : 180;

  const displayScreen = isDisplayScreen(source.displayScreen) ? source.displayScreen : 'scores';
  const displayScreens: Record<string, (typeof source.displayScreens)[string]> = {};

  for (const [key, screen] of Object.entries(source.displayScreens)) {
    if (isDisplayScreen(screen)) displayScreens[key] = screen;
  }

  return {
    ...DEFAULT_SETTINGS,
    tournamentName: source.tournamentName,
    language: source.language ?? 'en',
    theme: source.theme,
    primaryColor: source.primaryColor,
    accentColor: source.accentColor,
    logoDataUrl: source.logoDataUrl,
    showSponsorBar: source.showSponsorBar,
    invertDisplayColors: source.invertDisplayColors,
    displayScreen,
    publicDisplayScreen: isPublicDisplayScreen(source.publicDisplayScreen) ? source.publicDisplayScreen : 'scores',
    displayScreens,
    displayMessages: { ...source.displayMessages },
    displayMessage: source.displayMessages.both ?? null,
    clockStyle: source.clockStyle,
    defaultMatchDurationSec: duration,
    timerMode: firstMatch?.timer.mode ?? 'down',
    fieldNames: source.fieldNames.length > 0 ? source.fieldNames : snapshot.fields.map((field) => field.name),
  };
}

/** The two mutually exclusive competition slices a standings screen reads. */
interface PublicCompetition {
  radball: RadballCompetition | null;
  custom: CustomTournamentState | null;
}

/**
 * Rebuild the competition slice a standings screen needs.
 *
 * The wire model carries only public facts: tables, rankings, places and the
 * group/phase identity. A custom tournament must land in `state.custom` and a
 * Radball competition in `state.radball` -- putting both into `radball` with
 * empty phases is what made the public standings say "No groups" while the
 * tables were sitting right there in the snapshot.
 */
function competitionFromPublic(snapshot: PublicSnapshotState): PublicCompetition {
  const standings: PublicStandings | null = snapshot.standings;

  if (!standings) return { radball: null, custom: null };

  const isCustom = snapshot.tournament?.format === 'custom-tournament';
  const groupOrder = standings.groupOrder.length > 0 ? standings.groupOrder : Object.keys(standings.tables);
  const metas: Record<string, PublicGroupMeta> = {};

  for (const group of standings.groups) metas[group.id] = group;
  const fieldOf = (value: string | null): FieldId | null => (value !== null && isFieldId(value) ? value : null);

  if (isCustom) {
    const groups: Record<string, CustomGroup> = {};

    for (const id of groupOrder) {
      const meta = metas[id];
      groups[id] = {
        id,
        name: meta?.name ?? id,
        teamIds: meta?.teamIds ?? [],
        fieldId: fieldOf(meta?.fieldId ?? null),
      };
    }

    return {
      radball: null,
      custom: {
        groups,
        groupOrder: Object.keys(groups),
        tables: standings.tables,
        rankings: standings.rankings,
        places: standings.places,
        issues: [],
        tieBreaks: [],
      },
    };
  }

  // One synthetic phase is enough for the shared Radball standings view: it
  // groups every published table under one heading and needs no engine data.
  const syntheticPhaseId = 'public-groups';
  const phaseOrder = standings.phaseOrder.length > 0 ? standings.phaseOrder : [syntheticPhaseId];
  const phases: Record<string, RadballPhase> = {};

  for (const phase of standings.phases) {
    phases[phase.id] = {
      id: phase.id,
      kind: 'group-stage',
      name: phase.name,
      order: phase.order,
      groupIds: phase.groupIds,
      qualification: null,
      status: 'PENDING',
    };
  }

  if (phases[syntheticPhaseId] === undefined) {
    phases[syntheticPhaseId] = {
      id: syntheticPhaseId,
      kind: 'group-stage',
      name: '',
      order: 0,
      groupIds: groupOrder,
      qualification: null,
      status: 'PENDING',
    };
  }

  const groups: Record<string, RadballGroup> = {};

  for (const id of groupOrder) {
    const meta = metas[id];
    const phase = standings.phases.find((candidate) => candidate.groupIds.includes(id));
    groups[id] = {
      id,
      phaseId: phase?.id ?? syntheticPhaseId,
      name: meta?.name ?? id,
      teamIds: meta?.teamIds ?? [],
      doubleRoundRobin: meta?.doubleRoundRobin ?? false,
      qualifies: meta?.qualifies ?? 0,
      fieldId: fieldOf(meta?.fieldId ?? null),
    };
  }

  return {
    radball: {
      config: defaultRadballConfig(),
      system: 'standard',
      phases,
      phaseOrder,
      groups,
      groupOrder,
      tables: standings.tables,
      championId: snapshot.tournament?.championId ?? null,
      pendingFinal: null,
      decisionSeq: 0,
      ten: null,
    },
    custom: null,
  };
}

/** The tournaments a visitor can pick from, in the order the host published them. */
export function publicViewOptions(snapshot: PublicSnapshotState): { key: string; name: string; format: string }[] {
  if (snapshot.views && snapshot.views.length > 0) {
    return snapshot.views.map((view) => ({ key: view.key, name: view.name, format: view.format }));
  }

  return snapshot.tournament ? [{ key: snapshot.tournament.id, name: snapshot.tournament.name, format: snapshot.tournament.format }] : [];
}

/**
 * The fixtures on one field. A group's schedule is the field's schedule: the
 * game in progress there belongs to the field even when another group owns it.
 */
export function matchesOnField(matches: Record<string, Match>, fieldId: FieldId | null): Match[] {
  if (!fieldId) return [];

  return Object.values(matches).filter((match) => match.fieldId === fieldId);
}

/**
 * One group's schedule: its own fixtures, plus whatever is sitting on its
 * field.
 *
 * Filtering by field alone is not enough. A fixture that is still waiting in
 * the queue has no field yet -- only the game in play or already played keeps
 * one -- so a field filter reduced the schedule to the single game on the field
 * and hid every game still to come. The group's own games carry their
 * `groupId` from the first whistle, so the queue is included by identity.
 */
export function groupSchedule(state: TournamentState, groupId: string, fieldId: FieldId | null): Match[] {
  const order = state.matchOrder.length > 0 ? state.matchOrder : Object.keys(state.matches);
  const out: Match[] = [];

  for (const id of order) {
    const match = state.matches[id];

    if (!match) continue;

    const own =
      match.custom?.groupId === groupId || match.radball?.groupId === groupId;

    const onGroupField = fieldId !== null && match.fieldId === fieldId;

    if (own || onGroupField) out.push(match);
  }

  return out;
}

/** Hydrate a public snapshot into the state shape existing components expect. */
export function stateFromPublic(snapshot: PublicSnapshotState, viewKey?: string | null): TournamentState {
  const view = viewKey ? snapshot.views?.find((item) => item.key === viewKey) : undefined;

  const source: PublicSnapshotState = view
    ? {
        ...snapshot,
        tournament: {
          id: view.key,
          name: view.name,
          format: view.format,
          status: view.status,
          startedAt: null,
          completedAt: null,
          championId: null,
        },
        fields: view.fields,
        participants: view.participants,
        matches: view.matches,
        standings: view.standings,
      }
    : snapshot;

  const participants: Record<string, Participant> = {};

  for (const participant of source.participants) participants[participant.id] = participantFromPublic(participant);
  const matches: Record<string, Match> = {};

  for (const match of source.matches) matches[match.id] = matchFromPublic(match);
  const fields: Record<string, FieldState> = {};

  for (const field of source.fields) fields[field.id] = fieldFromPublic(field, source.matches);
  const teamLibrary: TeamLibrary = { teams: {}, order: [] };
  const savedTournaments: SavedTournamentLibrary = { entries: {}, order: [] };

  const tournament: Tournament | null = source.tournament
    ? {
        ...source.tournament,
        bracketSize: source.participants.length,
        rounds: 0,
        thirdPlaceMatch: false,
        seeded: false,
        seedValue: null,
        createdAt: source.publishedAt,
      }
    : null;

  return {
    tournament,
    participants,
    participantOrder: source.participants.map((participant) => participant.id),
    matches,
    matchOrder: source.matches.map((match) => match.id),
    fields,
    settings: settingsFromPublic(source),
    ...competitionFromPublic(source),
    teamLibrary,
    savedTournaments,
    sourceSetup: null,
    fieldRuns: {},
    activeFieldId: null,
    events: [],
    seq: source.publishedAt,
    updatedAt: source.publishedAt,
  };
}

function mergeById<T extends { id: string }>(current: T[], change: Upserts<T> | undefined): T[] {
  if (!change) return current;
  const byId = new Map(current.map((item) => [item.id, item]));

  for (const item of change.upserts) byId.set(item.id, item);

  for (const id of change.removals) byId.delete(id);

  return [...byId.values()];
}

/** Apply an incremental public change set, copy-on-write. */
export function applyPublicChanges(previous: PublicSnapshotState, changes: PublicChanges): PublicSnapshotState {
  const next: PublicSnapshotState = {
    ...previous,
    fields: mergeById(previous.fields, changes.fields),
    participants: mergeById(previous.participants, changes.participants),
    matches: mergeById(previous.matches, changes.matches),
    publishedAt: Date.now(),
  };

  if (changes.tournament !== undefined) next.tournament = changes.tournament;

  if (changes.views !== undefined) next.views = changes.views;

  if (changes.standings !== undefined) next.standings = changes.standings;

  if (changes.settings !== undefined) next.settings = changes.settings;

  return next;
}
