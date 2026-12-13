/**
 * Public-sync wire protocol.
 *
 * This module is intentionally self-contained: it is the contract between the
 * future local Public Sync Agent and this Worker. It has no Cloudflare
 * imports, so it can be unit-tested in isolation and later reused by the agent.
 *
 * Everything that crosses the network is validated here with strict schemas:
 * unknown keys, wrong types, out-of-range numbers and malformed ids are all
 * rejected before a Durable Object is asked to store anything.
 */

export const SYNC_SCHEMA = 1;

export const MAX_INGEST_BYTES = 4 * 1024 * 1024;

/** Fields that may appear in a record key (ids, group names, field ids). */
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
// Local match ids are composite, e.g. `t_abc:w0:0`; ':' is part of the id.
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const SYNC_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
const FINAL_KEY = /^(PLACEMENT_[0-9]+_[0-9]+|SEMIFINAL_[12]|THIRD_PLACE|FINAL)$/;

export const FORMATS = [
  'single-elimination',
  'double-elimination',
  'radball',
  'manual-schedule',
  'custom-tournament',
] as const;
export const STATUSES = ['DRAFT', 'RUNNING', 'COMPLETED', 'ARCHIVED'] as const;
export const BRACKETS = ['winners', 'losers', 'final', 'third-place', 'reset'] as const;
export const MATCH_STATES = [
  'WAITING',
  'READY',
  'ASSIGNED',
  'RUNNING',
  'PAUSED',
  'HALFTIME',
  'FINISHED',
  'CANCELLED',
] as const;
export const DISPLAY_SCREENS = ['scores', 'pause', 'logo', 'clock', 'standings', 'results', 'rotation'] as const;

/** The hall's screens plus the public-only `switch` (standings / schedule tabs). */
export const PUBLIC_DISPLAY_SCREENS = [...DISPLAY_SCREENS, 'switch'] as const;
export const CLOCK_STYLES = ['classic', 'digital', 'analog'] as const;
export const STANDING_STATUSES = ['qualified', 'playoff', 'tied', 'open', 'eliminated'] as const;

/* ------------------------------------------------------------------ */
/* Public data model                                                   */
/* ------------------------------------------------------------------ */

export interface PublicTournament {
  id: string;
  name: string;
  format: (typeof FORMATS)[number];
  status: (typeof STATUSES)[number];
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
  periodStartElapsedMs: number;
  period: 1 | 2;
  periodCount: 1 | 2;
  periodDurationSec: number;
  breakEndsAt: number | null;
  /** The break countdown while the operator is holding it, in ms. */
  breakRemainingMs: number | null;
  expired: boolean;
}

export interface PublicMatch {
  id: string;
  tournamentId: string;
  round: number;
  roundName: string;
  position: number;
  bracket: (typeof BRACKETS)[number];
  state: (typeof MATCH_STATES)[number];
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
  status: (typeof STANDING_STATUSES)[number];
  note: string | null;
}

export interface PublicPlace {
  place: number;
  teamId: string | null;
  source: string;
  matchId: string | null;
}

export interface PublicGroupMeta {
  id: string;
  name: string;
  teamIds: string[];
  fieldId: string | null;
  doubleRoundRobin: boolean;
  qualifies: number;
}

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

/** One running tournament in a channel that can carry several events. */
export interface PublicTournamentView {
  key: string;
  name: string;
  format: (typeof FORMATS)[number];
  status: (typeof STATUSES)[number];
  fields: PublicField[];
  participants: PublicParticipant[];
  matches: PublicMatch[];
  standings: PublicStandings | null;
}

export interface PublicSnapshotState {
  tournament: PublicTournament | null;
  /** Every running tournament, including the focused one. Absent on old snapshots. */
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

/**
 * Several consecutive events in one POST. One HTTP request carries the whole
 * queue backlog the local agent drained, instead of one request per change.
 * Every event must belong to `syncId` and chain without a gap.
 */
export interface BatchEnvelope {
  schema: 1;
  kind: 'batch';
  syncId: string;
  events: EventEnvelope[];
}

export type IngestEnvelope = SnapshotEnvelope | EventEnvelope | BatchEnvelope;

/** Hard cap on one batch body; the local agent stays well below it. */
export const MAX_BATCH_EVENTS = 100;

/* ------------------------------------------------------------------ */
/* Validation primitives                                               */
/* ------------------------------------------------------------------ */

export class SchemaError extends Error {
  constructor(
    public readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'SchemaError';
  }
}

function fail(path: string, message: string): never {
  throw new SchemaError(path, message);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function object(value: unknown, path: string, allowed: readonly string[]): Record<string, unknown> {
  if (!isObject(value)) fail(path, 'must be an object');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`${path}.${key}`, 'unknown key');
  }
  // A JSON object can carry an own "__proto__" key; never let one through.
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')) fail(path, 'unsafe key __proto__');
  return value as Record<string, unknown>;
}

function string(value: unknown, path: string, max: number, min = 1): string {
  if (typeof value !== 'string') fail(path, 'must be a string');
  const trimmed = value;
  if (trimmed.length < min || trimmed.length > max) fail(path, `length must be ${min}..${max}`);
  return trimmed;
}

function id(value: unknown, path: string): string {
  const result = string(value, path, 64);
  if (!ID_PATTERN.test(result)) fail(path, 'invalid id');
  return result;
}

function offset(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 8_640_000_000_000_000) {
    fail(path, 'must be a safe non-negative epoch value');
  }
  return value;
}

function integer(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    fail(path, `must be an integer in ${min}..${max}`);
  }
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (value !== true && value !== false) fail(path, 'must be a boolean');
  return value;
}

function enumeration<T extends string>(value: unknown, path: string, values: readonly T[]): T {
  if (typeof value !== 'string' || !values.includes(value as T)) fail(path, `must be one of ${values.join(', ')}`);
  return value as T;
}

function nullable<T>(value: unknown, path: string, inner: (v: unknown, p: string) => T): T | null {
  if (value === null) return null;
  return inner(value, path);
}

function array<T>(value: unknown, path: string, inner: (v: unknown, p: string) => T, max: number): T[] {
  if (!Array.isArray(value)) fail(path, 'must be an array');
  if (value.length > max) fail(path, `at most ${max} entries are allowed`);
  return value.map((entry, index) => inner(entry, `${path}[${index}]`));
}

function record<T>(
  value: unknown,
  path: string,
  inner: (v: unknown, p: string) => T,
  maxKeys = 64,
): Record<string, T> {
  if (!isObject(value)) fail(path, 'must be an object');
  const out: Record<string, T> = {};
  let count = 0;
  for (const [key, entry] of Object.entries(value)) {
    if (!KEY_PATTERN.test(key) || key === '__proto__') fail(path, `invalid key ${key}`);
    count += 1;
    if (count > maxKeys) fail(path, `at most ${maxKeys} keys are allowed`);
    out[key] = inner(entry, `${path}.${key}`);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Nested model validators                                             */
/* ------------------------------------------------------------------ */

function tournament(value: unknown, path: string): PublicTournament {
  const o = object(value, path, [
    'id', 'name', 'format', 'status', 'startedAt', 'completedAt', 'championId',
  ]);
  return {
    id: id(o.id, `${path}.id`),
    name: string(o.name, `${path}.name`, 120),
    format: enumeration(o.format, `${path}.format`, FORMATS),
    status: enumeration(o.status, `${path}.status`, STATUSES),
    startedAt: nullable(o.startedAt, `${path}.startedAt`, (v, p) => offset(v, p)),
    completedAt: nullable(o.completedAt, `${path}.completedAt`, (v, p) => offset(v, p)),
    championId: nullable(o.championId, `${path}.championId`, (v, p) => id(v, p)),
  };
}

function field(value: unknown, path: string): PublicField {
  const o = object(value, path, ['id', 'name']);
  const fieldId = string(o.id, `${path}.id`, 2);
  if (!/^[1-8]$/.test(fieldId)) fail(`${path}.id`, 'field id must be 1..8');
  return { id: fieldId, name: string(o.name, `${path}.name`, 40) };
}

function participant(value: unknown, path: string): PublicParticipant {
  const o = object(value, path, ['id', 'name', 'team', 'seed', 'logo', 'fieldId']);
  return {
    id: id(o.id, `${path}.id`),
    name: string(o.name, `${path}.name`, 120),
    team: nullable(o.team, `${path}.team`, (v, p) => string(v, p, 120)),
    seed: nullable(o.seed, `${path}.seed`, (v, p) => integer(v, p, 0, 10_000)),
    logo: nullable(o.logo, `${path}.logo`, (v, p) => string(v, p, 200)),
    // Older agents did not publish the home field. Accept their participants
    // with none instead of rejecting the whole snapshot.
    fieldId:
      o.fieldId === undefined
        ? null
        : nullable(o.fieldId, `${path}.fieldId`, (v, p) => {
            const f = string(v, p, 2);
            if (!/^[1-8]$/.test(f)) fail(p, 'field id must be 1..8');
            return f;
          }),
  };
}

function timer(value: unknown, path: string): PublicTimer {
  const o = object(value, path, [
    'mode', 'running', 'anchorAt', 'elapsedMs', 'periodStartElapsedMs', 'period', 'periodCount',
    'periodDurationSec', 'breakEndsAt', 'breakRemainingMs', 'expired',
  ]);
  return {
    mode: enumeration(o.mode, `${path}.mode`, ['down', 'up'] as const),
    running: bool(o.running, `${path}.running`),
    anchorAt: nullable(o.anchorAt, `${path}.anchorAt`, (v, p) => offset(v, p)),
    elapsedMs: offset(o.elapsedMs, `${path}.elapsedMs`),
    // Older agents omitted the half's base; zero keeps their snapshots readable.
    periodStartElapsedMs:
      o.periodStartElapsedMs === undefined ? 0 : offset(o.periodStartElapsedMs, `${path}.periodStartElapsedMs`),
    period: integer(o.period, `${path}.period`, 1, 2) as 1 | 2,
    periodCount: integer(o.periodCount, `${path}.periodCount`, 1, 2) as 1 | 2,
    periodDurationSec: integer(o.periodDurationSec, `${path}.periodDurationSec`, 1, 86_400),
    breakEndsAt: nullable(o.breakEndsAt, `${path}.breakEndsAt`, (v, p) => offset(v, p)),
    breakRemainingMs:
      o.breakRemainingMs === undefined ? null : nullable(o.breakRemainingMs, `${path}.breakRemainingMs`, (v, p) => offset(v, p)),
    expired: bool(o.expired, `${path}.expired`),
  };
}

function match(value: unknown, path: string): PublicMatch {
  const o = object(value, path, [
    'id', 'tournamentId', 'round', 'roundName', 'position', 'bracket', 'state',
    'participantAId', 'participantBId', 'scoreA', 'scoreB', 'winnerId', 'fieldId',
    'startedAt', 'finishedAt', 'halftimeScore', 'timer', 'radball', 'custom', 'shootout',
  ]);
  const halftime = nullable(o.halftimeScore, `${path}.halftimeScore`, (v, p) => {
    const half = object(v, p, ['a', 'b']);
    return { a: integer(half.a, `${p}.a`, 0, 100_000), b: integer(half.b, `${p}.b`, 0, 100_000) };
  });
  const radball = nullable(o.radball, `${path}.radball`, (v, p) => {
    const r = object(v, p, ['phaseId', 'groupId', 'matchType', 'finalKey']);
    const finalKey = nullable(r.finalKey, `${p}.finalKey`, (x, q) => {
      const key = string(x, q, 40);
      if (!FINAL_KEY.test(key)) fail(q, 'invalid final key');
      return key;
    });
    return {
      phaseId: nullable(r.phaseId, `${p}.phaseId`, (x, q) => id(x, q)),
      groupId: nullable(r.groupId, `${p}.groupId`, (x, q) => id(x, q)),
      matchType: nullable(r.matchType, `${p}.matchType`, (x, q) => string(x, q, 40)),
      finalKey,
    };
  });
  const custom = nullable(o.custom, `${path}.custom`, (v, p) => {
    const c = object(v, p, ['groupId', 'places']);
    return {
      groupId: nullable(c.groupId, `${p}.groupId`, (x, q) => id(x, q)),
      places: nullable(c.places, `${p}.places`, (x, q) => {
        if (!Array.isArray(x) || x.length !== 2) fail(q, 'must be a pair');
        return [integer(x[0], `${q}[0]`, 1, 10_000), integer(x[1], `${q}[1]`, 1, 10_000)] as [number, number];
      }),
    };
  });
  const shootout = nullable(o.shootout, `${path}.shootout`, (v, p) => {
    const s = object(v, p, ['attempts', 'decided', 'winnerId']);
    return {
      attempts: integer(s.attempts, `${p}.attempts`, 0, 100),
      decided: bool(s.decided, `${p}.decided`),
      winnerId: nullable(s.winnerId, `${p}.winnerId`, (x, q) => id(x, q)),
    };
  });
  return {
    id: id(o.id, `${path}.id`),
    tournamentId: id(o.tournamentId, `${path}.tournamentId`),
    round: integer(o.round, `${path}.round`, 0, 1000),
    roundName: string(o.roundName, `${path}.roundName`, 80),
    position: integer(o.position, `${path}.position`, 0, 10_000),
    bracket: enumeration(o.bracket, `${path}.bracket`, BRACKETS),
    state: enumeration(o.state, `${path}.state`, MATCH_STATES),
    participantAId: nullable(o.participantAId, `${path}.participantAId`, (v, p) => id(v, p)),
    participantBId: nullable(o.participantBId, `${path}.participantBId`, (v, p) => id(v, p)),
    scoreA: integer(o.scoreA, `${path}.scoreA`, 0, 100_000),
    scoreB: integer(o.scoreB, `${path}.scoreB`, 0, 100_000),
    winnerId: nullable(o.winnerId, `${path}.winnerId`, (v, p) => id(v, p)),
    fieldId: nullable(o.fieldId, `${path}.fieldId`, (v, p) => {
      const f = string(v, p, 2);
      if (!/^[1-8]$/.test(f)) fail(p, 'field id must be 1..8');
      return f;
    }),
    startedAt: nullable(o.startedAt, `${path}.startedAt`, (v, p) => offset(v, p)),
    finishedAt: nullable(o.finishedAt, `${path}.finishedAt`, (v, p) => offset(v, p)),
    halftimeScore: halftime,
    timer: timer(o.timer, `${path}.timer`),
    radball,
    custom,
    shootout,
  };
}

function standingRow(value: unknown, path: string): PublicStandingRow {
  const o = object(value, path, [
    'teamId', 'played', 'won', 'drawn', 'lost', 'goalsFor', 'goalsAgainst',
    'goalDiff', 'points', 'rank', 'status', 'note',
  ]);
  const counter = (key: string, min: number, max: number): number =>
    integer(o[key], `${path}.${key}`, min, max);
  return {
    teamId: id(o.teamId, `${path}.teamId`),
    played: counter('played', 0, 10_000),
    won: counter('won', 0, 10_000),
    drawn: counter('drawn', 0, 10_000),
    lost: counter('lost', 0, 10_000),
    goalsFor: counter('goalsFor', 0, 1_000_000),
    goalsAgainst: counter('goalsAgainst', 0, 1_000_000),
    goalDiff: integer(o.goalDiff, `${path}.goalDiff`, -1_000_000, 1_000_000),
    points: counter('points', -1_000_000, 1_000_000),
    rank: counter('rank', 1, 10_000),
    status: enumeration(o.status, `${path}.status`, STANDING_STATUSES),
    note: nullable(o.note, `${path}.note`, (v, p) => string(v, p, 200)),
  };
}

function standings(value: unknown, path: string): PublicStandings {
  const o = object(value, path, ['tables', 'rankings', 'places', 'groups', 'groupOrder', 'phases', 'phaseOrder']);

  // An older agent publishes tables without group metadata. Keep accepting it:
  // the site can still fall back to the group ids in the tables themselves.
  const groups = array(o.groups ?? [], `${path}.groups`, (v, p) => {
    const group = object(v, p, ['id', 'name', 'teamIds', 'fieldId', 'doubleRoundRobin', 'qualifies']);

    return {
      id: id(group.id, `${p}.id`),
      name: string(group.name, `${p}.name`, 80),
      teamIds: array(group.teamIds, `${p}.teamIds`, (x, q) => id(x, q), 256),
      fieldId: nullable(group.fieldId, `${p}.fieldId`, (x, q) => id(x, q)),
      doubleRoundRobin: bool(group.doubleRoundRobin, `${p}.doubleRoundRobin`),
      qualifies: integer(group.qualifies, `${p}.qualifies`, 0, 100),
    };
  }, 64);

  const phases = array(o.phases ?? [], `${path}.phases`, (v, p) => {
    const phase = object(v, p, ['id', 'name', 'order', 'groupIds']);

    return {
      id: id(phase.id, `${p}.id`),
      name: string(phase.name, `${p}.name`, 80),
      order: integer(phase.order, `${p}.order`, 0, 1000),
      groupIds: array(phase.groupIds, `${p}.groupIds`, (x, q) => id(x, q), 64),
    };
  }, 64);

  return {
    tables: record(o.tables, `${path}.tables`, (v, p) => array(v, p, standingRow, 256), 32),
    rankings: record(o.rankings, `${path}.rankings`, (v, p) => array(v, p, (x, q) => id(x, q), 256), 32),
    places: array(o.places, `${path}.places`, (v, p) => {
      const place = object(v, p, ['place', 'teamId', 'source', 'matchId']);
      return {
        place: integer(place.place, `${p}.place`, 1, 10_000),
        teamId: nullable(place.teamId, `${p}.teamId`, (x, q) => id(x, q)),
        source: string(place.source, `${p}.source`, 80),
        matchId: nullable(place.matchId, `${p}.matchId`, (x, q) => id(x, q)),
      };
    }, 256),
    groups,
    groupOrder: array(o.groupOrder ?? [], `${path}.groupOrder`, (x, q) => id(x, q), 64),
    phases,
    phaseOrder: array(o.phaseOrder ?? [], `${path}.phaseOrder`, (x, q) => id(x, q), 64),
  };
}

function settings(value: unknown, path: string): PublicSettings {
  const o = object(value, path, [
    'tournamentName', 'language', 'theme', 'primaryColor', 'accentColor',
    'logoDataUrl', 'showSponsorBar', 'invertDisplayColors', 'displayScreen',
    'publicDisplayScreen', 'clockStyle', 'fieldNames', 'displayScreens', 'displayMessages',
  ]);
  return {
    tournamentName: string(o.tournamentName, `${path}.tournamentName`, 80),
    language: nullable(o.language, `${path}.language`, (v, p) => enumeration(v, p, ['en', 'de'] as const)),
    theme: enumeration(o.theme, `${path}.theme`, ['dark', 'light'] as const),
    primaryColor: color(o.primaryColor, `${path}.primaryColor`),
    accentColor: color(o.accentColor, `${path}.accentColor`),
    logoDataUrl: nullable(o.logoDataUrl, `${path}.logoDataUrl`, (v, p) => string(v, p, 400_000)),
    showSponsorBar: bool(o.showSponsorBar, `${path}.showSponsorBar`),
    invertDisplayColors: bool(o.invertDisplayColors, `${path}.invertDisplayColors`),
    displayScreen: enumeration(o.displayScreen, `${path}.displayScreen`, DISPLAY_SCREENS),
    // Older agents have not published this setting yet. Accept their settings
    // object and fall back to the board, so redeploying the Worker never cuts
    // off a still-running host app mid-tournament.
    publicDisplayScreen:
      o.publicDisplayScreen === undefined
        ? 'scores'
        : enumeration(o.publicDisplayScreen, `${path}.publicDisplayScreen`, PUBLIC_DISPLAY_SCREENS),
    clockStyle: enumeration(o.clockStyle, `${path}.clockStyle`, CLOCK_STYLES),
    fieldNames: array(o.fieldNames, `${path}.fieldNames`, (v, p) => string(v, p, 40), 8),
    displayScreens: record(o.displayScreens, `${path}.displayScreens`, (v, p) =>
      enumeration(v, p, DISPLAY_SCREENS), 8),
    displayMessages: record(o.displayMessages, `${path}.displayMessages`, (v, p) =>
      nullable(v, p, (x, q) => string(x, q, 200)), 8),
  };
}

function color(value: unknown, path: string): string {
  const result = string(value, path, 16);
  if (!HEX_COLOR.test(result)) fail(path, 'must be a hex colour');
  return result;
}

function event(value: unknown, path: string): PublicEvent {
  const o = object(value, path, ['seq', 'ts', 'type', 'fieldId', 'matchId', 'message', 'text']);
  const text = o.text === undefined
    ? undefined
    : (() => {
        const t = object(o.text, `${path}.text`, ['key', 'params']);
        return {
          key: string(t.key, `${path}.text.key`, 120),
          params: record(t.params, `${path}.text.params`, (v, p) => {
            if (typeof v === 'string') return string(v, p, 200);
            if (typeof v === 'number' && Number.isSafeInteger(v)) return v;
            return fail(p, 'must be a string or integer');
          }, 16),
        };
      })();
  const out: PublicEvent = {
    seq: integer(o.seq, `${path}.seq`, 1, Number.MAX_SAFE_INTEGER),
    ts: offset(o.ts, `${path}.ts`),
    type: string(o.type, `${path}.type`, 64),
    fieldId: nullable(o.fieldId, `${path}.fieldId`, (v, p) => {
      const f = string(v, p, 2);
      if (!/^[1-8]$/.test(f)) fail(p, 'field id must be 1..8');
      return f;
    }),
    matchId: nullable(o.matchId, `${path}.matchId`, (v, p) => id(v, p)),
    message: string(o.message, `${path}.message`, 1000),
  };
  if (text) out.text = text;
  return out;
}

function tournamentView(value: unknown, path: string): PublicTournamentView {
  const o = object(value, path, [
    'key', 'name', 'format', 'status', 'fields', 'participants', 'matches', 'standings',
  ]);

  return {
    key: id(o.key, `${path}.key`),
    name: string(o.name, `${path}.name`, 120),
    format: enumeration(o.format, `${path}.format`, FORMATS),
    status: enumeration(o.status, `${path}.status`, STATUSES),
    fields: array(o.fields, `${path}.fields`, field, 8),
    participants: array(o.participants, `${path}.participants`, participant, 512),
    matches: array(o.matches, `${path}.matches`, match, 2000),
    standings: nullable(o.standings, `${path}.standings`, (v, p) => standings(v, p)),
  };
}

function snapshotState(value: unknown, path: string): PublicSnapshotState {
  const o = object(value, path, [
    'tournament', 'views', 'fields', 'participants', 'matches', 'standings', 'settings', 'events', 'publishedAt',
  ]);
  const out: PublicSnapshotState = {
    tournament: nullable(o.tournament, `${path}.tournament`, (v, p) => tournament(v, p)),
    fields: array(o.fields, `${path}.fields`, field, 8),
    participants: array(o.participants, `${path}.participants`, participant, 512),
    matches: array(o.matches, `${path}.matches`, match, 2000),
    standings: nullable(o.standings, `${path}.standings`, (v, p) => standings(v, p)),
    settings: settings(o.settings, `${path}.settings`),
    events: array(o.events, `${path}.events`, event, 200),
    publishedAt: offset(o.publishedAt, `${path}.publishedAt`),
  };

  if (o.views !== undefined) out.views = array(o.views, `${path}.views`, tournamentView, 8);

  return out;
}

function upserts<T>(
  value: unknown,
  path: string,
  item: (v: unknown, p: string) => T,
  max: number,
): Upserts<T> {
  const o = object(value, path, ['upserts', 'removals']);
  return {
    upserts: array(o.upserts, `${path}.upserts`, item, max),
    removals: array(o.removals, `${path}.removals`, (v, p) => id(v, p), max),
  };
}

function changes(value: unknown, path: string): PublicChanges {
  const o = object(value, path, [
    'tournament', 'views', 'fields', 'participants', 'matches', 'standings', 'settings', 'events',
  ]);
  const out: PublicChanges = {};
  if (o.tournament !== undefined) {
    out.tournament = nullable(o.tournament, `${path}.tournament`, (v, p) => tournament(v, p));
  }
  if (o.views !== undefined) out.views = array(o.views, `${path}.views`, tournamentView, 8);
  if (o.fields !== undefined) out.fields = upserts(o.fields, `${path}.fields`, field, 8);
  if (o.participants !== undefined) {
    out.participants = upserts(o.participants, `${path}.participants`, participant, 512);
  }
  if (o.matches !== undefined) out.matches = upserts(o.matches, `${path}.matches`, match, 2000);
  if (o.standings !== undefined) {
    out.standings = nullable(o.standings, `${path}.standings`, (v, p) => standings(v, p));
  }
  if (o.settings !== undefined) out.settings = settings(o.settings, `${path}.settings`);
  if (o.events !== undefined) out.events = array(o.events, `${path}.events`, event, 200);
  if (Object.keys(out).length === 0) fail(path, 'must contain at least one change');
  return out;
}

/* ------------------------------------------------------------------ */
/* Envelope validation                                                 */
/* ------------------------------------------------------------------ */

function syncId(value: unknown, path: string): string {
  const result = string(value, path, 64);
  if (!SYNC_ID_PATTERN.test(result)) fail(path, 'invalid sync id');
  return result;
}

function envelopeId(value: unknown, path: string): string {
  const result = string(value, path, 200);
  if (!/^[A-Za-z0-9_.:@-]+$/.test(result)) fail(path, 'invalid event id');
  return result;
}

/** Parse and strictly validate an ingest body. Throws `SchemaError` on failure. */
export function parseIngestEnvelope(value: unknown): IngestEnvelope {
  if (!isObject(value)) fail('$', 'must be an object');
  const schema = integer(value.schema, '$.schema', 1, 1);
  const kind = enumeration(value.kind, '$.kind', ['snapshot', 'event', 'batch'] as const);
  const batchSyncId = kind === 'batch' ? syncId(value.syncId, '$.syncId') : null;

  if (kind === 'batch') {
    const o = object(value, '$', ['schema', 'kind', 'syncId', 'events']);
    const events = array(o.events, '$.events', eventEnvelope, MAX_BATCH_EVENTS);
    if (events.length === 0) fail('$.events', 'at least one event is required');
    for (const [index, event] of events.entries()) {
      if (event.syncId !== batchSyncId) fail(`$.events[${index}].syncId`, 'event syncId must match the batch syncId');
      const previous = events[index - 1];
      if (previous && event.seq !== previous.seq + 1) fail(`$.events[${index}].seq`, 'batch events must be consecutive');
      if (event.prevSeq !== event.seq - 1) fail(`$.events[${index}].prevSeq`, 'prevSeq must chain to the previous sequence');
    }
    return { schema: schema as 1, kind: 'batch', syncId: batchSyncId as string, events };
  }

  const common = {
    schema: schema as 1,
    kind,
    syncId: syncId(value.syncId, '$.syncId'),
    seq: integer(value.seq, '$.seq', 1, Number.MAX_SAFE_INTEGER),
    eventId: envelopeId(value.eventId, '$.eventId'),
    createdAt: offset(value.createdAt, '$.createdAt'),
  };
  if (kind === 'snapshot') {
    const o = object(value, '$', ['schema', 'kind', 'syncId', 'seq', 'eventId', 'createdAt', 'state']);
    return { ...common, kind: 'snapshot', state: snapshotState(o.state, '$.state') };
  }
  const o = object(value, '$', [
    'schema', 'kind', 'syncId', 'seq', 'eventId', 'createdAt', 'prevSeq', 'changes',
  ]);
  return {
    ...common,
    kind: 'event',
    prevSeq: integer(o.prevSeq, '$.prevSeq', 0, Number.MAX_SAFE_INTEGER),
    changes: changes(o.changes, '$.changes'),
  };
}

function eventEnvelope(value: unknown, path: string): EventEnvelope {
  if (!isObject(value)) fail(path, 'must be an object');
  const o = object(value, path, [
    'schema', 'kind', 'syncId', 'seq', 'eventId', 'createdAt', 'prevSeq', 'changes',
  ]);
  if (integer(o.schema, `${path}.schema`, 1, 1) !== 1) fail(`${path}.schema`, 'must be 1');
  if (o.kind !== 'event') fail(`${path}.kind`, 'must be "event"');
  return {
    schema: 1,
    kind: 'event',
    syncId: syncId(o.syncId, `${path}.syncId`),
    seq: integer(o.seq, `${path}.seq`, 1, Number.MAX_SAFE_INTEGER),
    eventId: envelopeId(o.eventId, `${path}.eventId`),
    prevSeq: integer(o.prevSeq, `${path}.prevSeq`, 0, Number.MAX_SAFE_INTEGER),
    createdAt: offset(o.createdAt, `${path}.createdAt`),
    changes: changes(o.changes, `${path}.changes`),
  };
}

/** Validate a sync id coming from a public query string. */
export function parseSyncId(value: string | null): string {
  if (value === null) fail('syncId', 'query parameter syncId is required');
  return syncId(value, 'syncId');
}

/** Validate a bounded `after` cursor for the events endpoint. */
export function parseAfter(value: string | null): number {
  if (value === null) return 0;
  if (!/^[0-9]{1,16}$/.test(value)) fail('after', 'must be a non-negative integer');
  return integer(Number(value), 'after', 0, Number.MAX_SAFE_INTEGER);
}

/** Validate a bounded `limit` for the events endpoint. */
export function parseLimit(value: string | null): number {
  if (value === null) return 200;
  if (!/^[0-9]{1,5}$/.test(value)) fail('limit', 'must be an integer');
  return integer(Number(value), 'limit', 1, 1000);
}
