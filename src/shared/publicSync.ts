/**
 * Public projection — the single allowlist of tournament data that may leave
 * the PC. This module is pure and dependency-free (types only) so it can be
 * unit-tested without a server, a database or a network.
 *
 * Nothing here includes internal state: credentials, join links, local network
 * details, operator identities, team-library entries, saved setups, score
 * history, notes or the full audit log are all absent by construction.
 */
import type {
  AppEvent,
  Delta,
  FieldState,
  Match,
  Participant,
  Settings,
  StandingRow,
  Tournament,
  TournamentState,
} from './types';

export const PUBLIC_SYNC_SCHEMA = 1;

// Match ids are composite, e.g. `t_abc:w0:0`, so ':' is part of the vocabulary.
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

const FIELD_PATTERN = /^[1-8]$/;

const DISPLAY_SCREENS = ['scores', 'pause', 'logo', 'clock', 'standings', 'results', 'rotation'] as const;

// `switch` is public-only: two tabs the visitor operates instead of a screen
// the host has to change on their behalf.
const PUBLIC_DISPLAY_SCREENS = [...DISPLAY_SCREENS, 'switch'] as const;

const CLOCK_STYLES = ['classic', 'digital', 'analog'] as const;

const MAX_PUBLIC_EVENTS = 200;

export interface PublicTournament {
  id: string;
  name: string;
  format: Tournament['format'];
  status: Tournament['status'];
  startedAt: number | null;
  completedAt: number | null;
  championId: string | null;
}

export interface PublicField {
  id: string;
  name: string;
}

export interface PublicParticipant {
  id: string;
  name: string;
  team: string | null;
  seed: number | null;
  logo: string | null;
  /** The field the player was registered on; it decides which queue his games wait in. */
  fieldId: string | null;
}

export interface PublicTimer {
  mode: 'down' | 'up';
  running: boolean;
  anchorAt: number | null;
  elapsedMs: number;
  /** Where the current half began; without it a second half reads 0:00. */
  periodStartElapsedMs: number;
  period: 1 | 2;
  periodCount: 1 | 2;
  periodDurationSec: number;
  breakEndsAt: number | null;
  /** Held break countdown in ms; null while it runs or after the break. */
  breakRemainingMs: number | null;
  expired: boolean;
}

export interface PublicMatch {
  id: string;
  tournamentId: string;
  round: number;
  roundName: string;
  position: number;
  bracket: Match['bracket'];
  state: Match['state'];
  participantAId: string | null;
  participantBId: string | null;
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  fieldId: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  halftimeScore: { a: number; b: number } | null;
  timer: PublicTimer;
  radball: {
    phaseId: string | null;
    groupId: string | null;
    matchType: string | null;
    finalKey: string | null;
  } | null;
  custom: { groupId: string | null; places: [number, number] | null } | null;
  shootout: { attempts: number; decided: boolean; winnerId: string | null } | null;
}

export interface PublicStandingRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  rank: number;
  status: StandingRow['status'];
  note: string | null;
}

export interface PublicPlace {
  place: number;
  teamId: string | null;
  source: string;
  matchId: string | null;
}

/** A group's identity and label, so a spectator sees "Group A", not a raw id. */
export interface PublicGroupMeta {
  id: string;
  name: string;
  teamIds: string[];
  fieldId: string | null;
  doubleRoundRobin: boolean;
  qualifies: number;
}

/** A phase and the groups it holds, for the Radball standings view. */
export interface PublicPhaseMeta {
  id: string;
  name: string;
  order: number;
  groupIds: string[];
}

export interface PublicStandings {
  tables: Record<string, PublicStandingRow[]>;
  rankings: Record<string, string[]>;
  places: PublicPlace[];
  /** Group metadata is public: the names are what tables are titled with. */
  groups: PublicGroupMeta[];
  groupOrder: string[];
  phases: PublicPhaseMeta[];
  phaseOrder: string[];
}

export interface PublicSettings {
  tournamentName: string;
  language: 'en' | 'de' | null;
  theme: 'dark' | 'light';
  primaryColor: string;
  accentColor: string;
  logoDataUrl: string | null;
  showSponsorBar: boolean;
  invertDisplayColors: boolean;
  displayScreen: (typeof DISPLAY_SCREENS)[number];
  /** What the public site's Display page shows; independent of `displayScreen`. */
  publicDisplayScreen: (typeof PUBLIC_DISPLAY_SCREENS)[number];
  clockStyle: (typeof CLOCK_STYLES)[number];
  fieldNames: string[];
  displayScreens: Record<string, (typeof DISPLAY_SCREENS)[number]>;
  displayMessages: Record<string, string | null>;
}

export interface PublicEvent {
  seq: number;
  ts: number;
  type: string;
  fieldId: string | null;
  matchId: string | null;
  message: string;
  text?: { key: string; params: Record<string, string | number> };
}

/** One running tournament in the public mirror. Several can share a channel. */
export interface PublicTournamentView {
  key: string;
  name: string;
  format: Tournament['format'];
  status: Tournament['status'];
  fields: PublicField[];
  participants: PublicParticipant[];
  matches: PublicMatch[];
  standings: PublicStandings | null;
}

export interface PublicSnapshotState {
  tournament: PublicTournament | null;
  /** Every running tournament, including the focused one. Absent on older snapshots. */
  views?: PublicTournamentView[];
  fields: PublicField[];
  participants: PublicParticipant[];
  matches: PublicMatch[];
  standings: PublicStandings | null;
  settings: PublicSettings;
  events: PublicEvent[];
  publishedAt: number;
}

export interface Upserts<T> {
  upserts: T[];
  removals: string[];
}

export interface PublicChanges {
  tournament?: PublicTournament | null;
  views?: PublicTournamentView[];
  fields?: Upserts<PublicField>;
  participants?: Upserts<PublicParticipant>;
  matches?: Upserts<PublicMatch>;
  standings?: PublicStandings | null;
  settings?: PublicSettings;
  events?: PublicEvent[];
}

/** Wire envelopes. `syncId` is the configured tournament id. */
export interface SnapshotEnvelope {
  schema: 1;
  kind: 'snapshot';
  syncId: string;
  seq: number;
  eventId: string;
  createdAt: number;
  state: PublicSnapshotState;
}

export interface EventEnvelope {
  schema: 1;
  kind: 'event';
  syncId: string;
  seq: number;
  eventId: string;
  prevSeq: number;
  createdAt: number;
  changes: PublicChanges;
}

export interface BatchEnvelope {
  schema: 1;
  kind: 'batch';
  syncId: string;
  events: EventEnvelope[];
}

export type PublicEnvelope = SnapshotEnvelope | EventEnvelope | BatchEnvelope;

/* ------------------------------------------------------------------ */
/* Guards                                                              */
/* ------------------------------------------------------------------ */

function safeId(value: string | null | undefined): string | null {
  if (!value) return null;

  return ID_PATTERN.test(value) ? value : null;
}

function safeField(value: string | null | undefined): string | null {
  if (!value) return null;

  return FIELD_PATTERN.test(value) ? value : null;
}

function safeTime(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;

  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function isDisplayScreen(value: string): value is (typeof DISPLAY_SCREENS)[number] {
  // SAFETY: the cast only widens a literal tuple to the string array its own
  // values already satisfy; the guard rejects every other string.
  return (DISPLAY_SCREENS as readonly string[]).includes(value);
}

function isPublicDisplayScreen(value: string): value is (typeof PUBLIC_DISPLAY_SCREENS)[number] {
  // SAFETY: the cast only widens the literal tuple to the string array its own
  // values already satisfy; the guard rejects every other string.
  return (PUBLIC_DISPLAY_SCREENS as readonly string[]).includes(value);
}

// SAFETY: EventTextParams is declared as string | number; the predicate only
// narrows that existing union, it does not invent a new shape.
function isStringParam(value: string | number): value is string {
  return typeof value === 'string';
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;

  return Math.min(max, Math.max(min, Math.round(value)));
}

/* ------------------------------------------------------------------ */
/* Per-slice projectors                                                */
/* ------------------------------------------------------------------ */

export function projectTournament(value: Tournament | null): PublicTournament | null {
  if (!value) return null;

  return {
    id: value.id,
    name: value.name.slice(0, 120),
    format: value.format,
    status: value.status,
    startedAt: safeTime(value.startedAt),
    completedAt: safeTime(value.completedAt),
    championId: safeId(value.championId),
  };
}

export function projectField(value: FieldState): PublicField | null {
  const id = safeField(value.id);

  if (!id) return null;

  return { id, name: value.name.slice(0, 40) };
}

export function projectParticipant(value: Participant): PublicParticipant | null {
  const id = safeId(value.id);

  if (!id) return null;

  return {
    id,
    name: value.name.slice(0, 120),
    team: value.team === null ? null : value.team.slice(0, 120),
    seed: value.seed === null ? null : clampNumber(value.seed, 0, 10_000),
    // The logo is a file name from the host's own folder, never a path.
    logo: value.logo === null ? null : value.logo.slice(0, 200),
    fieldId: safeField(value.fieldId),
  };
}

export function projectMatch(value: Match): PublicMatch | null {
  const id = safeId(value.id);
  const tournamentId = safeId(value.tournamentId);

  if (!id || !tournamentId) return null;
  const timer = value.timer;

  return {
    id,
    tournamentId,
    round: clampNumber(value.round, 0, 1000),
    roundName: value.roundName.slice(0, 80),
    position: clampNumber(value.position, 0, 10_000),
    bracket: value.bracket,
    state: value.state,
    participantAId: safeId(value.participantAId),
    participantBId: safeId(value.participantBId),
    scoreA: clampNumber(value.scoreA, 0, 100_000),
    scoreB: clampNumber(value.scoreB, 0, 100_000),
    winnerId: safeId(value.winnerId),
    fieldId: safeField(value.fieldId),
    startedAt: safeTime(value.startedAt),
    finishedAt: safeTime(value.finishedAt),
    halftimeScore: value.halftimeScore
      ? {
          a: clampNumber(value.halftimeScore.a, 0, 100_000),
          b: clampNumber(value.halftimeScore.b, 0, 100_000),
        }
      : null,
    timer: {
      mode: timer.mode === 'up' ? 'up' : 'down',
      running: timer.running === true,
      anchorAt: safeTime(timer.anchorAt),
      elapsedMs: safeTime(timer.elapsedMs) ?? 0,
      periodStartElapsedMs: safeTime(timer.periodStartElapsedMs) ?? 0,
      period: timer.period === 2 ? 2 : 1,
      periodCount: timer.periodCount === 2 ? 2 : 1,
      periodDurationSec: clampNumber(timer.periodDurationSec, 1, 86_400),
      breakEndsAt: safeTime(timer.breakEndsAt),
      breakRemainingMs: safeTime(timer.breakRemainingMs),
      expired: timer.expired === true,
    },
    radball: value.radball
      ? {
          phaseId: safeId(value.radball.phaseId),
          groupId: safeId(value.radball.groupId),
          matchType: value.radball.matchType === null ? null : value.radball.matchType.slice(0, 40),
          finalKey: value.radball.finalKey === null ? null : value.radball.finalKey.slice(0, 40),
        }
      : null,
    custom: value.custom
      ? {
          groupId: safeId(value.custom.groupId),
          places: value.custom.places
            ? [clampNumber(value.custom.places[0], 1, 10_000), clampNumber(value.custom.places[1], 1, 10_000)]
            : null,
        }
      : null,
    shootout: value.radball?.shootout
      ? {
          attempts: clampNumber(value.radball.shootout.attemptsPerTeam, 0, 100),
          decided: value.radball.shootout.decided === true,
          winnerId: safeId(value.radball.shootout.winnerId),
        }
      : null,
  };
}

function projectStandingRow(value: StandingRow): PublicStandingRow | null {
  const teamId = safeId(value.teamId);

  if (!teamId) return null;

  return {
    teamId,
    played: clampNumber(value.played, 0, 10_000),
    won: clampNumber(value.won, 0, 10_000),
    drawn: clampNumber(value.drawn, 0, 10_000),
    lost: clampNumber(value.lost, 0, 10_000),
    goalsFor: clampNumber(value.goalsFor, 0, 1_000_000),
    goalsAgainst: clampNumber(value.goalsAgainst, 0, 1_000_000),
    goalDiff: Math.min(1_000_000, Math.max(-1_000_000, Math.round(value.goalDiff) || 0)),
    points: Math.min(1_000_000, Math.max(-1_000_000, Math.round(value.points) || 0)),
    rank: clampNumber(value.rank, 1, 10_000),
    status: value.status,
    note: value.note === null ? null : value.note.slice(0, 200),
  };
}

function projectStandings(state: TournamentState): PublicStandings | null {
  const isCustom = state.tournament?.format === 'custom-tournament';
  const source = isCustom ? state.custom : state.radball;

  if (!source) return null;

  const tables: Record<string, PublicStandingRow[]> = {};

  for (const [groupId, rows] of Object.entries(source.tables)) {
    if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(groupId)) continue;
    tables[groupId] = rows.map(projectStandingRow).filter((row): row is PublicStandingRow => row !== null);
  }

  const rankings: Record<string, string[]> = {};
  const placeList = isCustom && state.custom ? state.custom.rankings : state.radball?.ten?.rankings ?? {};

  for (const [groupId, ids] of Object.entries(placeList)) {
    if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(groupId)) continue;
    rankings[groupId] = ids.map(safeId).filter((id): id is string => id !== null);
  }

  const places = isCustom
    ? (state.custom?.places ?? []).map((place) => ({
        place: clampNumber(place.place, 1, 10_000),
        teamId: safeId(place.teamId),
        source: place.source.slice(0, 80),
        matchId: safeId(place.matchId),
      }))
    : (state.radball?.ten?.ranking ?? []).map((place) => ({
        place: clampNumber(place.place, 1, 10_000),
        teamId: safeId(place.teamId),
        source: place.source.slice(0, 80),
        matchId: safeId(place.matchId),
      }));

  // A table without its group's name is a table nobody can read. Publish the
  // small identity slice too, so the spectator site titles each panel the way
  // the host authored it instead of showing "No groups" beside a full table.
  const groups: PublicGroupMeta[] = [];
  const groupOrder: string[] = [];
  const phases: PublicPhaseMeta[] = [];
  const phaseOrder: string[] = [];

  if (isCustom && state.custom) {
    for (const id of state.custom.groupOrder) {
      const group = state.custom.groups[id];

      if (!group || !ID_PATTERN.test(id)) continue;
      groups.push({
        id,
        name: group.name.slice(0, 80),
        teamIds: group.teamIds.map(safeId).filter((teamId): teamId is string => teamId !== null),
        fieldId: safeField(group.fieldId),
        doubleRoundRobin: false,
        qualifies: 0,
      });
      groupOrder.push(id);
    }
  } else if (state.radball) {
    for (const id of state.radball.groupOrder) {
      const group = state.radball.groups[id];

      if (!group || !ID_PATTERN.test(id)) continue;
      groups.push({
        id,
        name: group.name.slice(0, 80),
        teamIds: group.teamIds.map(safeId).filter((teamId): teamId is string => teamId !== null),
        fieldId: safeField(group.fieldId),
        doubleRoundRobin: group.doubleRoundRobin === true,
        qualifies: clampNumber(group.qualifies, 0, 100),
      });
      groupOrder.push(id);
    }

    for (const id of state.radball.phaseOrder) {
      const phase = state.radball.phases[id];

      if (!phase || !ID_PATTERN.test(id)) continue;
      phases.push({
        id,
        name: phase.name.slice(0, 80),
        order: clampNumber(phase.order, 0, 1000),
        groupIds: phase.groupIds.filter((groupId) => ID_PATTERN.test(groupId)).slice(0, 64),
      });
      phaseOrder.push(id);
    }
  }

  return { tables, rankings, places, groups, groupOrder, phases, phaseOrder };
}

export function projectSettings(value: Settings): PublicSettings {
  const displayScreens: Record<string, (typeof DISPLAY_SCREENS)[number]> = {};

  if (value.displayScreens) {
    for (const [key, screen] of Object.entries(value.displayScreens)) {
      if (safeField(key) && isDisplayScreen(screen)) displayScreens[key] = screen;
    }
  }

  const displayMessages: Record<string, string | null> = {};

  if (value.displayMessages) {
    for (const [key, message] of Object.entries(value.displayMessages)) {
      if (!safeField(key)) continue;
      displayMessages[key] = message === null ? null : message.slice(0, 200);
    }
  }

  return {
    tournamentName: value.tournamentName.slice(0, 80),
    // The website has a language of its own; null falls back to the hall's.
    language:
      value.publicLanguage === 'de' || value.publicLanguage === 'en'
        ? value.publicLanguage
        : value.language === 'de' || value.language === 'en'
          ? value.language
          : null,
    theme: value.theme === 'light' ? 'light' : 'dark',
    primaryColor: value.primaryColor.slice(0, 16),
    accentColor: value.accentColor.slice(0, 16),
    logoDataUrl: value.logoDataUrl === null ? null : value.logoDataUrl.slice(0, 400_000),
    showSponsorBar: value.showSponsorBar === true,
    invertDisplayColors: value.invertDisplayColors === true,
    displayScreen: isDisplayScreen(value.displayScreen) ? value.displayScreen : 'scores',
    publicDisplayScreen: isPublicDisplayScreen(value.publicDisplayScreen) ? value.publicDisplayScreen : 'scores',
    clockStyle:
      value.clockStyle === 'classic' || value.clockStyle === 'digital' || value.clockStyle === 'analog'
        ? value.clockStyle
        : 'classic',
    fieldNames: value.fieldNames.slice(0, 8).map((name) => name.slice(0, 40)),
    displayScreens,
    displayMessages,
  };
}

export function projectEvent(value: AppEvent): PublicEvent | null {
  if (!Number.isSafeInteger(value.seq) || value.seq < 1) return null;
  const params: Record<string, string | number> = {};

  if (value.text?.params) {
    for (const [key, entry] of Object.entries(value.text.params)) {
      if (isStringParam(entry)) params[key] = entry.slice(0, 200);
      else if (Number.isSafeInteger(entry)) params[key] = entry;
    }
  }

  const out: PublicEvent = {
    seq: value.seq,
    ts: safeTime(value.ts) ?? 0,
    type: value.type.slice(0, 64),
    fieldId: safeField(value.fieldId),
    matchId: safeId(value.matchId),
    message: value.message.slice(0, 1000),
  };

  if (value.text?.key) out.text = { key: value.text.key, params };

  return out;
}

/* ------------------------------------------------------------------ */
/* Whole-state / delta projection                                      */
/* ------------------------------------------------------------------ */

function viewFromState(state: TournamentState, key: string): PublicTournamentView | null {
  const tournament = state.tournament;

  if (!tournament) return null;

  const fields = Object.values(state.fields).map(projectField).filter((field): field is PublicField => field !== null);

  const participants = state.participantOrder
    .map((id) => state.participants[id])
    .filter((value): value is Participant => value !== undefined)
    .map(projectParticipant)
    .filter((value): value is PublicParticipant => value !== null);

  const matches = state.matchOrder
    .map((id) => state.matches[id])
    .filter((value): value is Match => value !== undefined)
    .map(projectMatch)
    .filter((value): value is PublicMatch => value !== null);

  return {
    key,
    name: tournament.name,
    format: tournament.format,
    status: tournament.status,
    fields,
    participants,
    matches,
    standings: projectStandings(state),
  };
}

/**
 * Every tournament currently on a field: the focused one plus each distinct
 * parked run. On a hall running two events the public site can then offer both
 * by name instead of making visitors guess a channel id.
 */
export function publicViewsOf(state: TournamentState): PublicTournamentView[] {
  const views: PublicTournamentView[] = [];
  const active = viewFromState(state, state.tournament?.id ?? 'active');

  if (active) views.push(active);
  const seen = new Set(views.map((view) => view.key));

  for (const run of Object.values(state.fieldRuns ?? {})) {
    if (!run || seen.has(run.runId)) continue;
    seen.add(run.runId);

    const viewState: TournamentState = {
      ...state,
      tournament: run.tournament,
      participants: run.participants,
      participantOrder: run.participantOrder,
      matches: run.matches,
      matchOrder: run.matchOrder,
      radball: run.radball,
      custom: run.custom,
      sourceSetup: run.sourceSetup,
      fieldRuns: {},
    };

    const view = viewFromState(viewState, run.runId);

    if (view) views.push(view);
  }

  return views;
}

export function buildPublicSnapshot(state: TournamentState, publishedAt = Date.now()): PublicSnapshotState {
  const fields = Object.values(state.fields).map(projectField).filter((field): field is PublicField => field !== null);

  const participants = state.participantOrder
    .map((id) => state.participants[id])
    .filter((value): value is Participant => value !== undefined)
    .map(projectParticipant)
    .filter((value): value is PublicParticipant => value !== null);

  const matches = state.matchOrder
    .map((id) => state.matches[id])
    .filter((value): value is Match => value !== undefined)
    .map(projectMatch)
    .filter((value): value is PublicMatch => value !== null);

  const events = state.events
    .slice(-MAX_PUBLIC_EVENTS)
    .map(projectEvent)
    .filter((value): value is PublicEvent => value !== null);

  return {
    tournament: projectTournament(state.tournament),
    views: publicViewsOf(state),
    fields,
    participants,
    matches,
    standings: projectStandings(state),
    settings: projectSettings(state.settings),
    events,
    publishedAt: safeTime(publishedAt) ?? 0,
  };
}

/**
 * Project one internal `Delta` into the public change vocabulary. Returns
 * `null` when the delta carries nothing that is safe and relevant publicly.
 */
export function projectDelta(delta: Delta, state: TournamentState): PublicChanges | null {
  const changes: PublicChanges = {};

  if (delta.tournament !== undefined) changes.tournament = projectTournament(delta.tournament);

  if (delta.settings !== undefined) changes.settings = projectSettings(delta.settings);

  if (delta.fields !== undefined || delta.removedFieldIds !== undefined) {
    changes.fields = {
      upserts: (delta.fields ?? []).map(projectField).filter((field): field is PublicField => field !== null),
      removals: (delta.removedFieldIds ?? []).map(safeField).filter((id): id is string => id !== null),
    };
  }

  if (delta.participants !== undefined || delta.removedParticipantIds !== undefined) {
    changes.participants = {
      upserts: (delta.participants ?? [])
        .map(projectParticipant)
        .filter((value): value is PublicParticipant => value !== null),
      removals: (delta.removedParticipantIds ?? []).map(safeId).filter((id): id is string => id !== null),
    };
  }

  if (delta.matches !== undefined || delta.removedMatchIds !== undefined) {
    changes.matches = {
      upserts: (delta.matches ?? []).map(projectMatch).filter((value): value is PublicMatch => value !== null),
      removals: (delta.removedMatchIds ?? []).map(safeId).filter((id): id is string => id !== null),
    };
  }

  if (delta.radball !== undefined || delta.custom !== undefined) {
    changes.standings = projectStandings(state);
  }

  // The chooser's names and each event's data can change together, so refresh
  // all views whenever the underlying competition changes.
  if (
    changes.tournament !== undefined ||
    changes.fields !== undefined ||
    changes.participants !== undefined ||
    changes.matches !== undefined ||
    changes.standings !== undefined ||
    delta.fieldRuns !== undefined
  ) {
    changes.views = publicViewsOf(state);
  }

  if (delta.events !== undefined) {
    const events = delta.events.map(projectEvent).filter((value): value is PublicEvent => value !== null);

    if (events.length > 0) changes.events = events;
  }

  return Object.keys(changes).length === 0 ? null : changes;
}
