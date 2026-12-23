/**
 * Shared domain model. Used by the backend engine, the HTTP layer, the
 * WebSocket protocol and the React client. Keep this file free of any
 * runtime dependency so it can be imported from every environment.
 */
import type { EventText } from './eventMessages';
import type { TournamentResults } from './stats';

/* ------------------------------------------------------------------ */
/* Parsed-JSON values and boundary guards                             */
/* ------------------------------------------------------------------ */

/**
 * The shape of one parsed JSON value. Everything that crossed the wire or a
 * file boundary and came out of `JSON.parse` carries this type from then on;
 * the decoders in `protocol.ts` narrow it into the domain types below. Keeping
 * the raw side named (instead of an anonymous `unknown`) is what makes the
 * boundary explicit: past `isRecord`, a value is either a `JsonValue` or a
 * checked domain type, never a maybe-anything.
 */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** True for a JSON string. */
export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** True for a JSON number (`NaN`/`Infinity` cannot be written in JSON, but field decoders still range-check). */
export function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

/** True for a JSON boolean, without picking up truthy/falsy stand-ins. */
export function isBoolean(value: unknown): value is boolean {
  return value === true || value === false;
}

/** True for a non-blank string, used where an empty value reads as "unset". */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * True for a plain JSON object (not an array, not a primitive). The narrowed
 * record carries `JsonValue` values, so the first boundary check already hands
 * the caller parsed data instead of `unknown`.
 */
export function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when `value` is one of the given string literals; narrows to that literal. */
export function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  const strings: readonly string[] = values;

  return strings.includes(value);
}

/* ------------------------------------------------------------------ */
/* Participants & tournament                                          */
/* ------------------------------------------------------------------ */

export interface Participant {
  id: string;
  name: string;
  team: string | null;
  /**
   * File name of this team's logo inside the host's logos folder, or null to
   * fall back to the folder's default. Copied off the library squad the roster
   * was built from, so a logo follows the team onto the boards.
   */
  logo: string | null;
  seed: number | null;
  checkedIn: boolean;
  createdAt: number;
  /**
   * Home field this participant was registered for ('1', '2', ...), or null
   * when unassigned. Informational: matches still flow across all fields
   * dynamically — but the draw and the board can show where everyone started.
   */
  fieldId: FieldId | null;
  /**
   * The two players of a 2er-Radball team, in seating order. Null in generic
   * tournament mode. The participant (team) stays the competitive unit:
   * points, ranking and progression always belong to it, never to a player.
   */
  players: [string, string] | null;
  /**
   * The team is absent but stays in the draw for balance. Every one of its
   * games is awarded 0:5 against it; games already finished are left alone.
   * Absent on snapshots written before the flag existed.
   */
  sick?: boolean;
}

/**
 * The competition structures the engine can run.
 *
 * `manual-schedule` is the odd one out and deliberately so: it has no structure
 * of its own. The host picks the teams, then writes down the fixtures they want
 * -- any pairing, any number of times, named whatever they like. Everything else
 * in this union derives its matches from the roster; this one stores them.
 *
 * `custom-tournament` is stored too, but it stores *references*: the host builds
 * groups and rounds in the wizard, and a round game's sides name a group place
 * ("1st from Group A") or an earlier game's outcome instead of a team, so the
 * engine can fill them in as results arrive.
 */
export type TournamentFormat =
  | 'single-elimination'
  | 'double-elimination'
  | 'radball'
  | 'manual-schedule'
  | 'custom-tournament';

export type TournamentStatus = 'DRAFT' | 'RUNNING' | 'COMPLETED' | 'ARCHIVED';

export interface Tournament {
  id: string;
  name: string;
  format: TournamentFormat;
  status: TournamentStatus;
  bracketSize: number;
  rounds: number;
  thirdPlaceMatch: boolean;
  seeded: boolean;
  seedValue: number | null;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  championId: string | null;
  /** Fields this event is played on. Empty/absent means every configured field. */
  fieldIds?: FieldId[];
  /**
   * The host asked the teams to change ends after the first half. Kept on the
   * event as well as on its matches so a fixture added later inherits the
   * choice. Absent means off (setups written before the option existed).
   */
  sideChange?: boolean;
}

/* ------------------------------------------------------------------ */
/* Matches                                                            */
/* ------------------------------------------------------------------ */

export type MatchState =
  | 'WAITING'
  | 'READY'
  | 'ASSIGNED'
  | 'RUNNING'
  | 'PAUSED'
  | 'HALFTIME'
  | 'FINISHED'
  | 'CANCELLED';

export const MATCH_STATES: MatchState[] = [
  'WAITING',
  'READY',
  'ASSIGNED',
  'RUNNING',
  'PAUSED',
  'HALFTIME',
  'FINISHED',
  'CANCELLED',
];

/**
 * The break between the two halves, unless the host sets another length.
 *
 * Long enough for the teams to change over and the hall to take a breath,
 * short enough that a two-field event does not lose a quarter of its evening
 * to the pause.
 */
export const DEFAULT_BREAK_DURATION_SEC = 120;

/**
 * The shortest and longest break a host may set, in seconds. Zero is allowed:
 * the clock then reads 00:00 and the host still decides when to start the
 * second half, which is exactly what "no pause" means on a field card.
 */
export const MIN_BREAK_DURATION_SEC = 0;

export const MAX_BREAK_DURATION_SEC = 60 * 60;

/**
 * Where a bracket slot gets its occupant from. `bye` means the slot is
 * permanently empty (participant count is not a power of two) which lets the
 * engine auto-advance the other side without waiting for a real match.
 *
 * `group-rank` is the dependency reference the 10-team Radball format needs: the
 * slot names a *group position* ("Group A, 1st place") instead of a team, so the
 * occupant is re-derived from the group table every time a result changes. Copying
 * a team name into the slot would freeze yesterday's answer; this cannot.
 */
export type SlotSource =
  | { kind: 'bye' }
  | { kind: 'participant'; participantId: string }
  | { kind: 'winner-of'; matchId: string }
  | { kind: 'loser-of'; matchId: string }
  | { kind: 'group-rank'; groupId: string; rank: number };

export interface TimerState {
  mode: 'down' | 'up';
  durationSec: number;
  periodCount: 1 | 2;
  period: 1 | 2;
  periodDurationSec: number;
  periodStartElapsedMs: number;
  /** Accumulated milliseconds while not running. */
  elapsedMs: number;
  running: boolean;
  /** Epoch ms at which the running segment started (null when paused). */
  anchorAt: number | null;
  expired: boolean;
  /**
   * Epoch ms at which the break between the two halves ends.
   *
   * Set when the match reaches its break, cleared when the second half
   * starts. It is an anchor rather than a tick, like every other clock in the
   * app: the server publishes the moment and each screen works out the rest
   * for itself, so a hundred projectors cost one message.
   */
  breakEndsAt: number | null;
  /**
   * The break countdown while it is held: milliseconds still to run. Null when
   * the break is either running or over. The operator can hold the break from
   * the field panel, which swaps this for `breakEndsAt` and back.
   */
  breakRemainingMs: number | null;
  /**
   * The half length the match was set up with. Retyping a clock during play
   * changes `periodDurationSec` so the typed time lands on the board, but the
   * half that has not been played yet keeps this length. Absent on snapshots
   * written before the field existed.
   */
  configuredPeriodDurationSec?: number;
}

export type ScoreActionKind =
  | 'score'
  | 'undo'
  | 'redo'
  | 'correct'
  | 'reset'
  | 'auto';

export interface ScoreAction {
  id: string;
  ts: number;
  /** null when the action affects both sides (reset / correct). */
  participantId: string | null;
  delta: number;
  kind: ScoreActionKind;
  actor: string;
  fieldId: FieldId | null;
  /** Scores before the action -- undo restores these. */
  prevA: number;
  prevB: number;
  /** Scores after the action -- redo restores these. */
  nextA: number;
  nextB: number;
  note: string | null;
}

export type BracketSide = 'winners' | 'losers' | 'final' | 'third-place' | 'reset';

export interface Match {
  id: string;
  tournamentId: string;
  round: number;
  roundName: string;
  position: number;
  bracketSlot: number;
  bracket: BracketSide;
  isThirdPlace: boolean;
  isGrandFinal: boolean;
  slotA: SlotSource;
  slotB: SlotSource;
  /** Resolved occupants (null while still waiting for a feeder match). */
  participantAId: string | null;
  participantBId: string | null;
  scoreA: number;
  scoreB: number;
  state: MatchState;
  fieldId: FieldId | null;
  winnerId: string | null;
  loserId: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  /**
   * The score at the break, once the match has had one. Null for a match that
   * has not reached its break, and for a match played in one half.
   */
  halftimeScore: HalftimeScore | null;
  /** Verlängerung recorded from the match-end dialog, on any match format. */
  overtime: CustomPlacementOvertime | null;
  /**
   * A 4-metre shootout decided by picking the winner on the field card. The
   * score on the board at that moment is kept as the shootout score.
   */
  shootoutDecision: { winnerId: string | null; a: number; b: number } | null;
  /**
   * The host asked the teams to change ends after the first half. Present only
   * on matches of a format that offers the option (custom tournament and manual
   * schedule); absent elsewhere, which also keeps the hand-swap arrow hidden.
   */
  sideChange?: boolean;
  /** Current display orientation; scores stay with their teams either way. */
  sidesSwapped?: boolean;
  timer: TimerState;
  nextWinMatchId: string | null;
  nextWinSlot: 'A' | 'B' | null;
  nextLoseMatchId: string | null;
  nextLoseSlot: 'A' | 'B' | null;
  history: ScoreAction[];
  redoStack: ScoreAction[];
  /** Manual override: engine will not re-derive the participants. */
  locked: boolean;
  note: string | null;
  /**
   * Radball competition metadata. Null for generic knockout matches. A set
   * value marks the match as part of the Radball phase model (group fixture,
   * placement, final or decision match) instead of an elimination bracket.
   */
  radball: RadballMatchMeta | null;
  /**
   * Custom-tournament metadata. Null outside `custom-tournament`. A group game
   * carries its `groupId` so the table can find it; a placement game carries
   * the two final places its winner and loser are awarded. A pure round game
   * needs no metadata beyond its slot references, but the meta is still written
   * so `finishMatch` can tell a draw-legal group game from a must-decide round
   * game without re-deriving the format.
   */
  custom: CustomMatchMeta | null;
}

/* ------------------------------------------------------------------ */
/* Radball 2er competition model (UCI ruleset)                        */
/* ------------------------------------------------------------------ */

/** Age categories with official half durations (seconds per half). */
export type RadballAgeCategory = 'U11' | 'U13' | 'U15' | 'U17' | 'U19' | 'U23' | 'ELITE';

export const RADBALL_HALF_SEC: Record<RadballAgeCategory, number> = {
  U11: 300,
  U13: 300,
  U15: 300,
  U17: 300,
  U19: 360,
  U23: 420,
  ELITE: 420,
};

export const RADBALL_AGE_CATEGORIES: RadballAgeCategory[] = ['U11', 'U13', 'U15', 'U17', 'U19', 'U23', 'ELITE'];

/** One half in seconds for the category (tournament reduced time forces 300). */
export function radballHalfSec(age: RadballAgeCategory, reducedTime: boolean): number {
  if (reducedTime) return 300;

  return RADBALL_HALF_SEC[age] ?? 420;
}

export type RadballPhaseKind =
  | 'round-robin'
  | 'group-stage'
  | 'final-round'
  | 'placement-round'
  | 'knockout'
  | 'decision'
  | 'shootout';

/** Which engine branch a match belongs to. Drives the whole lifecycle. */
export type RadballMatchKind = 'group' | 'knockout' | 'placement' | 'final' | 'decision';

/**
 * The explicit role a match plays in the competition, independent of which
 * engine branch runs it.
 *
 * `RadballMatchKind` answers "how is this match processed"; this answers "what is
 * this match *for*". A 10-team placement match is processed as a placement match
 * but exists to hand out 5th and 6th place, and the UI, the audit log and the
 * final ranking all need the second answer. Group fixtures carry
 * `GROUP_MATCH`; the generic formats leave this null.
 */
export type RadballMatchType =
  | 'GROUP_MATCH'
  | 'SEMIFINAL'
  | `PLACEMENT_${number}_${number}`
  | 'THIRD_PLACE'
  | 'FINAL';

/**
 * A unique key per final-phase match.
 *
 * `RadballMatchType` cannot be it: there are two semifinals and both are
 * `SEMIFINAL`, so anything keyed on the type alone would give them one id and
 * one queue slot. The key is what identifies a final-phase match in ids, in the
 * host's schedule order and on the wire; the type is the label the human reads.
 */
export type RadballFinalKey =
  | `PLACEMENT_${number}_${number}`
  | 'SEMIFINAL_1'
  | 'SEMIFINAL_2'
  | 'THIRD_PLACE'
  | 'FINAL';

/**
 * Every final-phase key for the ten-team World Cup, in the recommended order.
 *
 * The placement keys are a function of the group size -- two groups of N have
 * N-2 placement matches -- so this array is the documented ten-team case rather
 * than the general rule. `radballFinalKeys(groupSize)` in
 * `shared/radball10Structure` is the general one, and the engine uses that
 * against the competition's own group count rather than this list.
 */
export const RADBALL_FINAL_KEYS: RadballFinalKey[] = [
  'PLACEMENT_9_10',
  'PLACEMENT_7_8',
  'PLACEMENT_5_6',
  'SEMIFINAL_1',
  'SEMIFINAL_2',
  'THIRD_PLACE',
  'FINAL',
];

/** Which dependency edges of a match must be settled before it may be played. */
export type RadballDependency =
  /** Nothing: the teams are known from the start (group fixtures). */
  | 'none'
  /** Both sides come from final group positions. */
  | 'group-complete'
  /** Feeds on one semifinal's winner. */
  | 'semifinal-winner'
  /** Feeds on one semifinal's loser. */
  | 'semifinal-loser'
  /** Feeds on both semifinals. */
  | 'semifinals-complete';

export type RadballPhaseStatus = 'PENDING' | 'RUNNING' | 'COMPLETED';

export interface RadballPhase {
  id: string;
  kind: RadballPhaseKind;
  name: string;
  order: number;
  groupIds: string[];
  /** How teams reach this phase (final rounds). Null for entry phases. */
  qualification: { fromPhaseId: string | null; places: number } | null;
  status: RadballPhaseStatus;
}

export interface RadballGroup {
  id: string;
  phaseId: string;
  name: string;
  teamIds: string[];
  doubleRoundRobin: boolean;
  /** Top-N advance (0 = nobody advances from here). */
  qualifies: number;
  /**
   * Playing field this group belongs to. The 10-team format pins Group A to
   * Field 1 and Group B to Field 2 so both groups run in parallel; other formats
   * leave it null and fall back to the participants' home field.
   */
  fieldId: FieldId | null;
}

export type StandingStatus = 'qualified' | 'playoff' | 'tied' | 'open' | 'eliminated';

export interface StandingRow {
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
  status: StandingStatus;
  note: string | null;
}

/**
 * The score the teams had when the first half ended.
 *
 * Null until the match has been at its break. A game is reported as its two
 * halves as well as its final whistle, so the result sheet can show both.
 */
export interface HalftimeScore {
  a: number;
  b: number;
}

export interface ShootoutAttempt {
  /** Alternating throwing order, team A always throws first. */
  side: 'A' | 'B';
  /** Index of the throwing player within the team (0 or 1). */
  shooter: number;
  hit: boolean;
  suddenDeath: boolean;
}

export interface ShootoutState {
  attemptsPerTeam: number;
  attempts: ShootoutAttempt[];
  decided: boolean;
  winnerId: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface RadballMatchMeta {
  phaseId: string;
  groupId: string | null;
  kind: RadballMatchKind;
  /** Explicit competition role. Null for the generic Radball formats. */
  matchType: RadballMatchType | null;
  /** Unique key of a final-phase match. Null outside the ten-team format. */
  finalKey: RadballFinalKey | null;
  /** Semifinal number 1 or 2, for the matches that depend on one. */
  semiNumber: number | null;
  /** Which edges of the dependency chain must be settled first. */
  dependsOn: RadballDependency;
  /** Decision matches must produce a winner (shootout when level). */
  requiresWinner: boolean;
  /** Machine-readable reason, e.g. CHAMPIONSHIP_TIE. */
  decisionReason: string | null;
  sideChange: boolean;
  neutralBall: boolean;
  shootout: ShootoutState | null;
}

export interface RadballConfig {
  rulesetVersion: string;
  ageCategory: RadballAgeCategory;
  /** Tournament reduced time: every match 2x5 regardless of category. */
  reducedTime: boolean;
  /** Minimum rest between two matches of one team, minutes (0 = off). */
  minRestMinutes: number;
  winPoints: number;
  drawPoints: number;
  shootoutAttempts: number;
  /**
   * How a level final-phase match is decided.
   *
   * `shootout` is the Radball 4-meter shootout. `draw` records the level score
   * as a draw and lets the standings engine resolve it -- only ever used by the
   * 10-team format, whose placement matches are configured separately below.
   */
  tieResolution: 'shootout' | 'draw';
  /**
   * Tie rule for the 5/6, 7/8 and 9/10 placement matches in the 10-team format.
   * A level score here must still produce a defined place, so the default is a
   * shootout rather than a draw.
   */
  placementTieResolution: 'shootout' | 'draw';
}

export const RADBALL_RULESET_VERSION = 'uci_radball_2025';

export const RADBALL_10TEAM_RULESET_VERSION = 'uci_radball_2025_wc10';

export function defaultRadballConfig(age: RadballAgeCategory = 'ELITE'): RadballConfig {
  return {
    rulesetVersion: RADBALL_RULESET_VERSION,
    ageCategory: age,
    reducedTime: false,
    minRestMinutes: 0,
    winPoints: 3,
    drawPoints: 1,
    shootoutAttempts: 4,
    tieResolution: 'shootout',
    placementTieResolution: 'shootout',
  };
}

/** Group match duration: two halves of the category. */
export function radballMatchSec(config: RadballConfig): number {
  return radballHalfSec(config.ageCategory, config.reducedTime) * 2;
}

/** Decision match duration: a single half, never with side change. */
export function radballDecisionSec(config: RadballConfig): number {
  return radballHalfSec(config.ageCategory, config.reducedTime);
}

/**
 * The competition structures the Radball engine knows.
 *
 * `standard` is the free-form format: any number of groups, any number of teams,
 * an optional final round. `radball-10-team` is the documented UCI World Cup
 * shape -- exactly ten teams, two groups of five, and a fixed cross-group final
 * phase. They are different data, not different wording: the ten-team format
 * pins groups to fields, publishes A1-A5 / B1-B5 as derived references and
 * assigns places 1-10 from results, none of which make sense for a free-form
 * league. Both share the Radball match lifecycle, the standings maths and the
 * 4-meter shootout.
 */
export type RadballSystem = 'standard' | 'radball-10-team';

export interface RadballFinalPlacement {
  /** 1..10. */
  place: number;
  teamId: string | null;
  /** Where this place comes from, e.g. `FINAL`, `SEMIFINAL_1`, `GROUP_A_RANK_1`. */
  source: string;
  matchId: string | null;
}

export interface RadballFinalPhase {
  id: string;
  status: 'PENDING' | 'GENERATED';
  /** The six final-phase match ids, in creation order. */
  matchIds: string[];
  /** Host-configurable order. Never changes the dependencies. */
  order: RadballFinalKey[];
  /** True once the host confirmed "Generate final phase?". */
  confirmed: boolean;
}

export interface TournamentState10 {
  /** The explicit state machine the 10-team format runs on. */
  stage: Radball10Stage;
  /** groupId -> ordered team ids. The published A1-A5 / B1-B5 answers. */
  rankings: Record<string, string[]>;
  /** groupId -> true once every one of its ten fixtures is decided. */
  groupFrozen: Record<string, boolean>;
  /**
   * The final-phase descriptor. Always present, but `PENDING` until the host
   * confirms generation -- so the UI can offer it before it exists and refuse
   * afterwards, without a second null case to reason about.
   */
  final: RadballFinalPhase;
  ranking: RadballFinalPlacement[];
  /** Places still without an occupant, with the reason. Empty when valid. */
  issues: string[];
}

export type Radball10Stage =
  | 'SETUP'
  | 'GROUP_PHASE'
  | 'GROUP_PHASE_COMPLETE'
  | 'FINAL_PHASE_READY'
  | 'PLACEMENT_MATCHES'
  | 'SEMIFINALS'
  | 'THIRD_PLACE'
  | 'FINAL'
  | 'COMPLETED';

export interface RadballCompetition {
  config: RadballConfig;
  system: RadballSystem;
  phases: Record<string, RadballPhase>;
  phaseOrder: string[];
  groups: Record<string, RadballGroup>;
  groupOrder: string[];
  /** groupId -> ranked table rows. Recomputed server-side after every result. */
  tables: Record<string, StandingRow[]>;
  /** groupId -> host-set team order from the Results tab. Absent means automatic. */
  manualOrders: Record<string, string[]>;
  championId: string | null;
  /** Final-round template waiting for qualification. Null when none planned. */
  pendingFinal: { mode: 'round-robin' | 'ranking-matches' } | null;
  /** Monotonic counter for decision-match ids (persisted, reload-safe). */
  decisionSeq: number;
  /** The 10-team structure. Null for every other Radball format. */
  ten: TournamentState10 | null;
}

/* ------------------------------------------------------------------ */
/* Custom tournament (groups + self-authored rounds)                   */
/* ------------------------------------------------------------------ */

/**
 * Per-match metadata of the custom tournament. Only set for
 * `format === 'custom-tournament'`.
 *
 * A group game sets `groupId` so the table computation can find its results; a
 * placement game sets `places` (winner place, loser place). A round game that
 * neither belongs to a group nor awards places carries the meta with both null
 * -- it exists so the engine can tell the three kinds apart with one null
 * check, and so a persisted match keeps its role across a reload.
 */
/**
 * The Verlängerung of a level final-place game. The score at the end of
 * regulation is kept so the extra-time result is the difference to the match's
 * current score, and a score correction cannot quietly erase what was played.
 */
export interface CustomPlacementOvertime {
  regulationA: number;
  regulationB: number;
  /** Required extra time: one half of the game, in seconds. */
  durationSec: number;
}

export interface CustomMatchMeta {
  /** Deprecated: extra time now lives on `Match.overtime` for every format. */
  overtime?: CustomPlacementOvertime | null;
  groupId: string | null;
  /** [winnerPlace, loserPlace]. Null unless this game decides final places. */
  places: [number, number] | null;
  /** Deprecated: side changes now live on `Match` for every format. */
  sideChange: boolean;
  /** Deprecated: current orientation now lives on `Match`. */
  sidesSwapped: boolean;
}

/**
 * One group of the custom tournament. The host picks the members in the
 * wizard; `fieldId` optionally pins the group's games to one playing field's
 * queue (same mechanism as `RadballGroup.fieldId`).
 */
export interface CustomGroup {
  id: string;
  name: string;
  teamIds: string[];
  fieldId: FieldId | null;
}

/**
 * One line of the final ranking. Like `RadballFinalPlacement`, a place stores
 * the match that decided it, so the table reads as an assignment list the
 * engine recomputes from results rather than a frozen copy.
 */
export interface CustomPlace {
  place: number;
  teamId: string | null;
  source: string;
  matchId: string | null;
}

/**
 * The host's answer to a level group table: who won the 4-metre shootout.
 * Kept per pair, not baked into the ranking, so a corrected result can simply
 * ignore an answer whose pair is no longer level -- the same way a decision
 * match's shootout is kept beside the official score in Radball.
 */
export interface CustomTieBreak {
  groupId: string;
  winnerId: string;
  loserId: string;
}

/**
 * State of the custom tournament: the groups the host built, the tables and
 * published rankings derived from them, and the final places the placement
 * games have decided so far.
 *
 * Tables and rankings are server-computed after every result, exactly like the
 * Radball competition model; nothing here is copied forward by hand.
 */
export interface CustomTournamentState {
  groups: Record<string, CustomGroup>;
  groupOrder: string[];
  /** groupId -> ranked table rows. Recomputed server-side after every result. */
  tables: Record<string, StandingRow[]>;
  /** groupId -> ordered team ids, published once the group is complete. */
  rankings: Record<string, string[]>;
  /** Final ranking decided by placement games, sorted by place. */
  places: CustomPlace[];
  /** Places still without an occupant, with the reason. Empty when valid. */
  issues: string[];
  /** 4-metre shootout answers for level groups, one per settled pair. */
  tieBreaks: CustomTieBreak[];
  /** groupId -> host-set team order from the Results tab. Absent means automatic. */
  manualOrders: Record<string, string[]>;
}

/* ------------------------------------------------------------------ */
/* Team library                                                       */
/* ------------------------------------------------------------------ */

/**
 * A reusable 2er Radball team, stored independently of any tournament.
 *
 * The library is the host's own address book of clubs and players: it survives
 * creating, resetting and replacing a tournament, so the same squads can be
 * entered again next season without retyping them. The age group is a filing
 * label only -- the playing rules of a competition are set by
 * `RadballConfig.ageCategory` on the tournament itself.
 */
export interface TeamLibraryEntry {
  id: string;
  /** Squad name, unique across the whole library (case-insensitive). */
  name: string;
  /** Club or affiliation. Optional. */
  club: string | null;
  /** The two players, in seating order. Either name may be empty while the duo is unknown. */
  players: [string, string];
  ageCategory: RadballAgeCategory;
  /**
   * File name of this squad's logo in the host's logos folder, or null for the
   * folder's default. A plain file name and nothing else: the folder is the
   * host's own, and the server only ever serves names it has listed itself.
   */
  logo: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface TeamLibrary {
  teams: Record<string, TeamLibraryEntry>;
  /** Display order, the host's own sequence. Unknown ids are appended. */
  order: string[];
}

export function emptyTeamLibrary(): TeamLibrary {
  return { teams: {}, order: [] };
}

export function isRadballAgeCategory(value: unknown): value is RadballAgeCategory {
  return isString(value) && isOneOf(RADBALL_AGE_CATEGORIES, value);
}

/** Library teams in the host's order, dropping ids with no stored entry. */
export function orderedLibraryTeams(library: TeamLibrary | null | undefined): TeamLibraryEntry[] {
  if (!library) return [];
  const out: TeamLibraryEntry[] = [];
  const seen = new Set<string>();

  for (const id of library.order) {
    const entry = library.teams[id];

    if (!entry || seen.has(id)) continue;
    seen.add(id);
    out.push(entry);
  }

  for (const entry of Object.values(library.teams)) {
    if (!seen.has(entry.id)) out.push(entry);
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Saved tournaments                                                   */
/* ------------------------------------------------------------------ */

/** How the opening round of a knockout bracket is decided. */
export type DrawMode = 'auto' | 'manual';

/**
 * One fixture of a manual schedule, as the wizard holds it.
 *
 * The two sides are participant *keys* (`name|team`, lower-cased) rather than
 * ids, which is the vocabulary the wizard's own slot editor already speaks: a
 * saved setup is loaded back into a wizard where no participants exist yet, so
 * there is no id to reference. `fieldIndex` is 0-based rather than a field id so
 * renaming a playing field cannot orphan a fixture.
 */
export interface SavedManualMatch {
  a: string | null;
  b: string | null;
  /** The round or stage label the host typed, e.g. "Group stage", "Final". */
  round: string;
  /** Index into `fieldNames`, or null to leave the match unassigned. */
  fieldIndex: number | null;
}

/**
 * A manual schedule holds at most this many fixtures.
 *
 * The cap is not a gameplay limit -- a fortnight of round-robin fixtures would
 * fit -- it is the snapshot-size guard the roster already has, applied to the
 * one list that grows with the host's own typing rather than with the roster.
 */
export const MAX_MANUAL_MATCHES = 512;

/** Which Radball structure the setup describes. */
export type RadballSetupMode = 'standard' | 'advanced' | 'ten-team';

/** What happens once the Radball group stage is finished. */
export type RadballFinalMode = 'none' | 'round-robin' | 'ranking-matches';

/**
 * A whole tournament setup, kept so the host can run the same event again
 * without retyping it.
 *
 * This is deliberately the *wizard's* vocabulary rather than a create-command
 * payload: a saved setup is loaded straight back into the wizard, where the
 * host reviews it and can change anything before the bracket is generated.
 * Roster text is stored per playing field exactly as it was typed, so a load
 * hands back something the host can still read and edit.
 *
 * Like the team library it survives creating, replacing and resetting a
 * tournament -- a sports day is a recurring event, and next year's entries are
 * the same entries.
 */
export interface SavedTournamentSetup {
  version: 1;
  /** The name the setup was saved with, pre-filled into step 1 on load. */
  name: string;
  format: TournamentFormat;
  /** Playing-field display names, 1..MAX_FIELDS entries. */
  fieldNames: string[];
  /**
   * How many of those fields the tournament uses: the first N. Optional so a
   * shelf written before the count control existed still loads as "all of them".
   */
  fieldCount?: number;
  /** Roster text per field: `name, team, seed` for the knockout formats. */
  fieldBulk: string[];
  /** 2er roster text per field: `team, player 1, player 2` for Radball. */
  radballBulk: string[];
  thirdPlace: boolean;
  seeded: boolean;
  seedValue: string;
  drawMode: DrawMode;
  /** One entry per bracket slot: a participant key, or null for a bye. */
  manualSlots: (string | null)[];
  /**
   * The fixtures of a manual schedule, in the order the host listed them. Empty
   * for every other format, which has no fixtures until the engine draws them.
   */
  manualMatches: SavedManualMatch[];
  durationSec: number;
  scoringIncrements: number[];
  autoLoadNext: boolean;
  autoAssignNext: boolean;
  ageCategory: RadballAgeCategory;
  reducedTime: boolean;
  minRestMinutes: number;
  setupMode: RadballSetupMode;
  groupCount: number;
  doubleLeg: boolean;
  finalMode: RadballFinalMode;
  bdrPreset: boolean;
  /**
   * The custom tournament's authored structure, in the wizard's own vocabulary:
   * groups with their roster text as typed, the group games as participant-key
   * pairs, and the rounds with their slot drafts. Optional so a setup saved
   * before the format existed loads unchanged.
   */
  customGroups?: SavedCustomGroup[];
  customGroupGames?: SavedCustomGroupGame[];
  customRounds?: SavedCustomRound[];
  /** Change ends after the first half. Optional for setups saved before it existed. */
  sideChange?: boolean;
}

/**
 * One group of a saved custom-tournament setup: label, roster text, field pin.
 * A type alias rather than an interface: a saved setup travels as a
 * `JsonValue`, and only aliases carry the implicit index signature that allows
 * that.
 */
export type SavedCustomGroup = {
  name: string;
  /** Roster text exactly as typed: `name, team` lines. */
  csv: string;
  /** Pinned field id ('1'..'8'), or null. */
  fieldId: string | null;
};

/** One group game: two participant keys (`name|team`, lower-cased). */
export type SavedCustomGroupGame = {
  a: string | null;
  b: string | null;
};

/**
 * One side of a saved round game, as a slot draft string:
 * `p:<participant key>`, `g:<group index>:<rank>`, or `w:` / `l:` plus the
 * `<round index>:<game index>` of the earlier game it feeds from. Empty means
 * the side has not been chosen yet.
 */
export type SavedCustomSlot = string;

/** One game of a saved round. Both places set together make it a placement game. */
export type SavedCustomGame = {
  a: SavedCustomSlot;
  b: SavedCustomSlot;
  winnerPlace: number | null;
  loserPlace: number | null;
};

/** One authored round of a saved custom-tournament setup. */
export type SavedCustomRound = {
  name: string;
  games: SavedCustomGame[];
};

/** Which shelf an entry belongs to on the Tournament page. */
export type SavedTournamentCategory = 'saved' | 'finished';

export interface SavedTournamentEntry {
  id: string;
  /**
   * The label the host filed it under. The setup carries its own `name` too;
   * this one is the shelf label and is what the load list shows.
   */
  name: string;
  setup: SavedTournamentSetup;
  createdAt: number;
  updatedAt: number;
  /** Absent on older entries, which all belong to the ordinary saved shelf. */
  category?: SavedTournamentCategory;
  /** Set on auto-filed finished entries so the same event is never filed twice. */
  finishedTournamentId?: string | null;
  finishedAt?: number | null;
  /** Statistics captured when the event was filed, so the shelf can show them later. */
  results?: TournamentResults | null;
}

export interface SavedTournamentLibrary {
  entries: Record<string, SavedTournamentEntry>;
  /** Filing order. Unknown ids are appended; listing sorts by `updatedAt`. */
  order: string[];
}

/**
 * Match length a saved setup falls back to when it carries none.
 *
 * Ten minutes: the same value the setup wizard itself falls back to when its
 * duration box is empty or unreadable, so a hand-edited saved file and a blank
 * wizard agree on what "unset" means.
 */
export const SAVED_SETUP_DEFAULT_DURATION_SEC = 600;

/** The canonical shape every saved setup falls back to, field by field. */
export function emptySavedTournamentSetup(): SavedTournamentSetup {
  return {
    version: 1,
    name: '',
    format: 'single-elimination',
    fieldNames: defaultFieldNames(DEFAULT_FIELD_COUNT),
    fieldBulk: [],
    radballBulk: [],
    thirdPlace: true,
    seeded: true,
    seedValue: '',
    drawMode: 'auto',
    manualSlots: [],
    manualMatches: [],
    durationSec: SAVED_SETUP_DEFAULT_DURATION_SEC,
    scoringIncrements: [1, 2, 3],
    autoLoadNext: true,
    autoAssignNext: true,
    ageCategory: 'ELITE',
    reducedTime: false,
    minRestMinutes: 0,
    setupMode: 'standard',
    groupCount: 1,
    doubleLeg: false,
    finalMode: 'none',
    bdrPreset: false,
    customGroups: [],
    customGroupGames: [],
    customRounds: [],
  };
}

export function emptySavedTournamentLibrary(): SavedTournamentLibrary {
  return { entries: {}, order: [] };
}

/**
 * Saved setups, most recently updated first.
 *
 * Unlike the team library there is no host-authored order to keep: what the
 * list needs to answer is "which one do I run next?", and the setup saved or
 * renamed last is that one. Ties fall back to newest-created first, then id,
 * so the order is stable across reloads.
 */
export function orderedSavedTournaments(
  library: SavedTournamentLibrary | null | undefined,
): SavedTournamentEntry[] {
  if (!library) return [];
  const out: SavedTournamentEntry[] = [];
  const seen = new Set<string>();

  for (const id of library.order) {
    const entry = library.entries[id];

    if (!entry || seen.has(id)) continue;
    seen.add(id);
    out.push(entry);
  }

  for (const entry of Object.values(library.entries)) {
    if (!seen.has(entry.id)) out.push(entry);
  }

  return out.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}

export function isTournamentFormat(value: unknown): value is TournamentFormat {
  return (
    value === 'single-elimination' ||
    value === 'double-elimination' ||
    value === 'radball' ||
    value === 'manual-schedule' ||
    value === 'custom-tournament'
  );
}

export function isDrawMode(value: unknown): value is DrawMode {
  return value === 'auto' || value === 'manual';
}

export function isRadballSetupMode(value: unknown): value is RadballSetupMode {
  return value === 'standard' || value === 'advanced' || value === 'ten-team';
}

export function isRadballFinalMode(value: unknown): value is RadballFinalMode {
  return value === 'none' || value === 'round-robin' || value === 'ranking-matches';
}

/* ------------------------------------------------------------------ */
/* Fields                                                             */
/* ------------------------------------------------------------------ */

/**
 * Playing-field identifier. Numeric strings starting at '1'. The tournament
 * can be configured with 1..MAX_FIELDS playing fields; the default is two.
 */
export type FieldId = string;

export const MIN_FIELDS = 1;

export const MAX_FIELDS = 8;

export const DEFAULT_FIELD_COUNT = 2;

/**
 * Roster ceiling, shared by the command validators and the engine so both
 * refuse at the same line: a validator that lets 512 through only hands the
 * host a mid-apply engine error instead of an early, readable one.
 */
export const MAX_PARTICIPANTS = 256;

/** True for a well-formed field id ('1'..MAX_FIELDS). */
export function isFieldId(value: unknown): value is FieldId {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2) return false;

  if (!/^[1-9][0-9]*$/.test(value)) return false;
  const num = Number(value);

  return num >= MIN_FIELDS && num <= MAX_FIELDS;
}

/** Canonical numeric ordering for field ids ('10' sorts after '9'). */
export function compareFieldIds(a: string, b: string): number {
  return Number(a) - Number(b);
}

/** Default display names for `count` playing fields. */
export function defaultFieldNames(count: number): string[] {
  const names: string[] = [];

  for (let i = 1; i <= count; i += 1) names.push(`Field ${i}`);

  return names;
}

export interface FieldState {
  id: FieldId;
  name: string;
  matchId: string | null;
  /** Operator session currently holding the field lock (never a secret). */
  controlledBy: string | null;
  controlledSince: number | null;
}

/* ------------------------------------------------------------------ */
/* Settings                                                           */
/* ------------------------------------------------------------------ */

export type Theme = 'dark' | 'light';

export type WinCondition = 'manual' | 'points' | 'timer' | 'either';

/**
 * What a display screen is showing.
 *
 * `scores` is the board the display has always drawn -- one flip-score sheet
 * per field. The rest replace it with a full-screen view, and they exist
 * because the projector is already on the wall: between games it should be able
 * to say "Pause", carry the club's crest, show the wall clock, publish the
 * tables, or list the running order -- without anybody tabbing to another app.
 *
 * Every playing field owns its display (`/display/1`, `/display/2`, ...), and
 * each one can show something different: Field 1 the running game while Field 2
 * shows the clock, or either one the standings. The combined display
 * (`/display`) follows the hall-wide `displayScreen` value.
 *
 * The information wall (`/display/infos`) is a display of its own, like a field
 * page. It reads its own picture from `INFO_SCREENS`: the combined score board
 * of every playing field, the informational views, or their rotation.
 */
export type DisplayScreen = 'scores' | 'pause' | 'logo' | 'clock' | 'standings' | 'results' | 'rotation';

/** Every display screen, in the order a switcher lists them. */
export const DISPLAY_SCREENS: DisplayScreen[] = [
  'scores',
  'pause',
  'logo',
  'clock',
  'standings',
  'results',
  'rotation',
];

/** True for a well-formed display screen. */
export function isDisplayScreen(value: unknown): value is DisplayScreen {
  return isString(value) && isOneOf(DISPLAY_SCREENS, value);
}

/**
 * The screens the public site can show. `switch` is public-only: it puts the
 * standings and the schedule behind two tabs the visitor operates, so the host
 * does not have to change the setting whenever the hall wants the other view.
 * The hall's own projectors keep the ordinary `DisplayScreen` catalogue.
 */
export type PublicDisplayScreen = DisplayScreen | 'switch';

/** Every screen the public website selector offers, in menu order. */
export const PUBLIC_DISPLAY_SCREENS: PublicDisplayScreen[] = [...DISPLAY_SCREENS, 'switch'];

/** True for a well-formed public display screen. */
export function isPublicDisplayScreen(value: unknown): value is PublicDisplayScreen {
  return isString(value) && isOneOf(PUBLIC_DISPLAY_SCREENS, value);
}

/**
 * The screens the Infos wall (`/display/infos`) may show: the combined score
 * board of every field, plus the informational pictures. The pause notice is
 * not offered: the wall has no match of its own and never takes a field's
 * break.
 */
export const INFO_SCREENS: DisplayScreen[] = ['scores', 'logo', 'clock', 'standings', 'results', 'rotation'];

/** True for a screen the Infos wall may show. */
export function isInfoScreen(value: unknown): value is DisplayScreen {
  return isString(value) && isOneOf(INFO_SCREENS, value);
}

/**
 * The key the Infos wall keeps its picture under in `displayScreens` and
 * `displayMessages`, beside the field ids ('1', '2', ...). It is not a playing
 * field: the wall is its own page, with no match and no break of its own.
 */
export const INFOS_TARGET = 'infos';

/**
 * What the Infos wall shows: the host's choice when it is one of `INFO_SCREENS`,
 * and the rotation of all of them otherwise -- which is what the wall showed
 * before it could be chosen.
 */
export function infosScreenFor(
  settings: { displayScreens?: JsonValue } | null | undefined,
): DisplayScreen {
  const maps: Record<string, JsonValue> = isRecord(settings?.displayScreens) ? settings.displayScreens : {};
  const own = maps[INFOS_TARGET];

  return isInfoScreen(own) ? own : 'rotation';
}

/**
 * The look of the clock screen: the hall clock with the games under it, a bare
 * digital readout, or an analog wall clock.
 */
export type ClockStyle = 'classic' | 'digital' | 'analog';

/** The clock styles a switcher offers, in the order the dropdown lists them. */
export const CLOCK_STYLES: ClockStyle[] = ['classic', 'digital', 'analog'];

/** True for a well-formed clock style. */
export function isClockStyle(value: unknown): value is ClockStyle {
  return isString(value) && isOneOf(CLOCK_STYLES, value);
}

/**
 * Text size on the hall displays, in percent of the projector layout's own
 * sizes. 100 is the untouched design; the ends of the range are still readable
 * from the back of a hall and small enough for a short wall.
 */
export const MIN_DISPLAY_FONT_SCALE_PCT = 75;

export const MAX_DISPLAY_FONT_SCALE_PCT = 150;

export const DEFAULT_DISPLAY_FONT_SCALE_PCT = 100;

/** True for a whole display text size inside the 75..150% range. */
export function isDisplayFontScalePct(value: unknown): value is number {
  return (
    isNumber(value) &&
    Number.isInteger(value) &&
    value >= MIN_DISPLAY_FONT_SCALE_PCT &&
    value <= MAX_DISPLAY_FONT_SCALE_PCT
  );
}

/**
 * The typeface on the hall displays. Every option is a stack of fonts that
 * ship with Windows, macOS, iOS and Android -- the app has no webfonts and
 * runs offline, so a display can only use faces the device already has.
 */
export type DisplayFont =
  | 'system'
  | 'arial'
  | 'calibri'
  | 'segoe'
  | 'verdana'
  | 'tahoma'
  | 'trebuchet'
  | 'times'
  | 'georgia'
  | 'courier'
  | 'consolas';

/** The display fonts a switcher offers, in the order the settings page lists them. */
export const DISPLAY_FONTS: DisplayFont[] = [
  'system',
  'arial',
  'calibri',
  'segoe',
  'verdana',
  'tahoma',
  'trebuchet',
  'times',
  'georgia',
  'courier',
  'consolas',
];

export const DEFAULT_DISPLAY_FONT: DisplayFont = 'system';

/** True for a well-formed display font. */
export function isDisplayFont(value: unknown): value is DisplayFont {
  return isString(value) && isOneOf(DISPLAY_FONTS, value);
}

/**
 * The CSS font stack for each choice. `system` is null so the display keeps
 * the design's own UI and numeral stacks; every other choice names a font
 * installed on most Windows PCs, with a similar fallback for other devices.
 */
export const DISPLAY_FONT_STACKS: Record<DisplayFont, string | null> = {
  system: null,
  arial: "Arial, 'Helvetica Neue', Helvetica, sans-serif",
  calibri: "Calibri, Candara, 'Segoe UI', Arial, sans-serif",
  segoe: "'Segoe UI', system-ui, Arial, sans-serif",
  verdana: "Verdana, Geneva, Tahoma, sans-serif",
  tahoma: "Tahoma, Verdana, 'Segoe UI', sans-serif",
  trebuchet: "'Trebuchet MS', 'Lucida Grande', Arial, sans-serif",
  times: "'Times New Roman', Times, serif",
  georgia: "Georgia, 'Times New Roman', Times, serif",
  courier: "'Courier New', Courier, monospace",
  consolas: "Consolas, 'Courier New', ui-monospace, monospace",
};

/** How much extra space sits between letters on the hall displays. */
export type DisplayLetterSpacing = 'tight' | 'normal' | 'wide' | 'extra-wide';

/** The letter spacing choices a switcher offers, in display order. */
export const DISPLAY_LETTER_SPACINGS: DisplayLetterSpacing[] = ['tight', 'normal', 'wide', 'extra-wide'];

export const DEFAULT_DISPLAY_LETTER_SPACING: DisplayLetterSpacing = 'normal';

/** True for a well-formed display letter spacing. */
export function isDisplayLetterSpacing(value: unknown): value is DisplayLetterSpacing {
  return isString(value) && isOneOf(DISPLAY_LETTER_SPACINGS, value);
}

/**
 * The amount added to every letter spacing in the display stylesheet, in em.
 * Normal is zero so the design's own spacing is kept.
 */
export const DISPLAY_LETTER_SPACING_VALUES: Record<DisplayLetterSpacing, string> = {
  tight: '-0.015em',
  normal: '0em',
  wide: '0.04em',
  'extra-wide': '0.08em',
};

/** How much extra space sits between lines of text on the hall displays. */
export type DisplayLineSpacing = 'tight' | 'normal' | 'wide' | 'extra-wide';

/** The line spacing choices a switcher offers, in display order. */
export const DISPLAY_LINE_SPACINGS: DisplayLineSpacing[] = ['tight', 'normal', 'wide', 'extra-wide'];

export const DEFAULT_DISPLAY_LINE_SPACING: DisplayLineSpacing = 'normal';

/** True for a well-formed display line spacing. */
export function isDisplayLineSpacing(value: unknown): value is DisplayLineSpacing {
  return isString(value) && isOneOf(DISPLAY_LINE_SPACINGS, value);
}

/**
 * The amount added to every line height in the display stylesheet, as a
 * unitless offset. Normal is zero so the design's own spacing is kept.
 */
export const DISPLAY_LINE_SPACING_VALUES: Record<DisplayLineSpacing, number> = {
  tight: -0.2,
  normal: 0,
  wide: 0.2,
  'extra-wide': 0.4,
};

/**
 * Which screen a display shows: its own per-field value when set, otherwise
 * the hall-wide fallback. `target` is a field id ('1', '2', ...) or 'both' for
 * the combined display. Unknown targets read as the fallback, so an older
 * client and a legacy snapshot agree on the board.
 */
export function displayScreenFor(
  settings: { displayScreen?: JsonValue; displayScreens?: JsonValue } | null | undefined,
  target: string | null | undefined,
): DisplayScreen {
  const fallback: DisplayScreen = isDisplayScreen(settings?.displayScreen) ? settings.displayScreen : 'scores';

  if (!target || target === 'both' || target === 'all' || target === 'combined') return fallback;
  const maps: Record<string, JsonValue> = isRecord(settings?.displayScreens) ? settings.displayScreens : {};
  const own = maps[target];

  return isDisplayScreen(own) ? own : fallback;
}

/**
 * Text size on a display: its own per-field value when set, otherwise the
 * hall-wide fallback. Mirrors `displayScreenFor`: `target` is a field id
 * ('1', '2', ...) or 'both' for the combined display. An older snapshot with
 * no per-field map reads the hall-wide value for every field.
 */
export function displayFontScaleFor(
  settings: { displayFontScalePct?: unknown; displayFontScales?: JsonValue } | null | undefined,
  target: string | null | undefined,
): number {
  const fallbackRaw = settings?.displayFontScalePct;

  const fallback = isDisplayFontScalePct(fallbackRaw)
    ? fallbackRaw
    : DEFAULT_DISPLAY_FONT_SCALE_PCT;

  if (!target || target === 'both' || target === 'all' || target === 'combined') return fallback;
  const maps: Record<string, JsonValue> = isRecord(settings?.displayFontScales) ? settings.displayFontScales : {};
  const own = maps[target];

  return isDisplayFontScalePct(own) ? own : fallback;
}

/**
 * The screen the public spectator site shows. It has its own value so the host
 * can leave the hall's projectors on the clock while the website runs the
 * score board (or the other way round). An older snapshot without the field
 * reads as the board, the same way the hall display does.
 */
export function publicDisplayScreenOf(
  settings: { publicDisplayScreen?: JsonValue } | null | undefined,
): PublicDisplayScreen {
  return isPublicDisplayScreen(settings?.publicDisplayScreen) ? settings.publicDisplayScreen : 'scores';
}

/**
 * The screen a field's own display shows while its match is at the break.
 *
 * At halftime the hall has to be told that the game stopped and teams change
 * ends, so the field's screen says PAUSE -- but only while it is showing the
 * score board. A screen the host chose on purpose -- the wall clock, the club
 * crest, the tables -- keeps that picture: the break does not take over a
 * screen the host picked.
 *
 * A pause in a running half (the Zeitstopp / Timestopp button) does not switch
 * the screen: the board stays up, the clock holds, and the label above the
 * clock says that the time is stopped.
 *
 * The board comes back by itself when the second half starts, because the
 * screen was never changed -- only what is drawn on it. A match that is
 * cancelled, finished or taken off the field is no longer at the break, and
 * the wall goes back to what it was showing.
 *
 * The combined display (`/display`) shows every field at once, so it never
 * takes one field's break onto the whole wall: the caller does not ask.
 */
export function screenAtBreak(
  screen: DisplayScreen,
  matchState: MatchState | null | undefined,
): DisplayScreen {
  if (matchState === 'HALFTIME' && screen === 'scores') return 'pause';

  return screen;
}

/**
 * The pause/logo caption a display shows: its own per-field message when set,
 * otherwise the hall-wide one. Mirrors `displayScreenFor`.
 */
export function displayMessageFor(
  settings: { displayMessage?: JsonValue; displayMessages?: JsonValue } | null | undefined,
  target: string | null | undefined,
): string | null {
  const fallback = isNonEmptyString(settings?.displayMessage) ? settings.displayMessage : null;

  if (!target || target === 'both' || target === 'all' || target === 'combined') return fallback;
  const maps: Record<string, JsonValue> = isRecord(settings?.displayMessages) ? settings.displayMessages : {};
  const own = maps[target];

  if (isNonEmptyString(own)) return own;

  // An explicit per-field null clears the fallback for that display only.
  if (target in maps) return null;

  return fallback;
}

export interface Settings {
  /* General */
  tournamentName: string;
  /* Language: `en` or `de`. Absent in backups written before the setting existed. */
  language?: 'en' | 'de';
  /**
   * The language of the **public spectator site**, kept apart from `language`
   * (the hall's own): the people at home may read German while the hall reads
   * English. Null -- and absent, on older snapshots -- means "the hall's
   * language", so an untouched install publishes one language everywhere.
   */
  publicLanguage?: 'en' | 'de' | null;
  /* Appearance */
  theme: Theme;
  primaryColor: string;
  accentColor: string;
  logoDataUrl: string | null;
  showSponsorBar: boolean;
  invertDisplayColors: boolean;
  /**
   * What the combined display (`/display`) shows right now. Defaults to the
   * score board, so a hall that never touches it sees exactly what it always
   * saw. Each field display (`/display/1`, ...) falls back to this when it has
   * no per-field value yet.
   */
  displayScreen: DisplayScreen;
  /**
   * What the **public spectator site** shows on its Display page. Kept apart
   * from `displayScreen` on purpose: the hall's projectors and the public
   * mirror have different audiences, and changing one must never move the
   * other. Defaults to the score board, so an untouched tournament publishes
   * the board without the host having to open a second settings page.
   */
  publicDisplayScreen: PublicDisplayScreen;
  /**
   * Per-field display overrides, keyed by field id ('1', '2', ...). Each field
   * has its own TV/projector page and its own control to switch it between
   * game, clock, standings and the other screens.
   */
  displayScreens?: Record<string, DisplayScreen>;
  displayMessages?: Record<string, string | null>;
  /**
   * The line under the “Pause” heading, and the caption on the logo screen.
   * Null (or empty) leaves the headline to speak for itself.
   */
  displayMessage: string | null;
  /**
   * The look of the clock screen. Absent in backups written before the setting
   * existed; the hall clock is what an older snapshot keeps showing.
   */
  clockStyle?: ClockStyle;
  /**
   * Hall-wide fallback text size on the displays, as a percentage. Each field
   * keeps its own size in `displayFontScales`; a field without one reads this
   * value. 100 keeps the sizes the layout was designed for.
   */
  displayFontScalePct: number;
  /**
   * Per-field text sizes, keyed by field id ('1', '2', ...), as a percentage.
   * A field display reads its own value; the combined display scales each
   * field's board with that field's value.
   */
  displayFontScales?: Record<string, number>;
  /**
   * The typeface on the hall displays. One value drives every display screen,
   * like the text size above. `system` keeps the design's own faces.
   */
  displayFont: DisplayFont;
  /**
   * Extra space between letters on the hall displays. Like the typeface, one
   * value drives every display screen and `normal` keeps the designed spacing.
   */
  displayLetterSpacing: DisplayLetterSpacing;
  /**
   * Extra space between lines of text on the hall displays. Like the letter
   * spacing, one value drives every display screen and `normal` keeps the
   * designed line height.
   */
  displayLineSpacing: DisplayLineSpacing;
  /* Scoring */
  defaultMatchDurationSec: number;
  /**
   * How long the break between the two halves lasts, in seconds.
   *
   * The countdown starts when the first half ends and stops at zero: the
   * second half is still started by the host, because the teams have to be
   * back on their feet first.
   */
  breakDurationSec: number;
  scoringIncrements: number[];
  winCondition: WinCondition;
  maxScore: number | null;
  allowDraws: boolean;
  timerMode: 'down' | 'up';
  /* Fields: one display name per playing field (1..MAX_FIELDS entries). */
  fieldNames: string[];
  autoLoadNext: boolean;
  autoAssignNext: boolean;
  /* Security: the operator PIN itself lives in access.json, never in the state. */
  operatorPinSet: boolean;
  /* Network */
  port: number;
  advertisedHost: string | null;
  /* Backup */
  autoBackupEnabled: boolean;
  autoBackupIntervalMin: number;
}

/* ------------------------------------------------------------------ */
/* Audit log                                                          */
/* ------------------------------------------------------------------ */

export type AppEventType =
  | 'SCORE_UPDATED'
  | 'SCORE_UNDONE'
  | 'SCORE_REDONE'
  | 'SCORE_CORRECTED'
  | 'MATCH_RESET'
  | 'MATCH_STARTED'
  | 'MATCH_PAUSED'
  | 'MATCH_RESUMED'
  | 'MATCH_HALFTIME'
  | 'MATCH_SECOND_HALF_STARTED'
  | 'MATCH_SIDES_SWAPPED'
  | 'MATCH_FINISHED'
  | 'MATCH_CANCELLED'
  | 'MATCH_ASSIGNED'
  | 'MATCH_UNASSIGNED'
  | 'MATCH_REORDERED'
  | 'MATCH_ADDED'
  | 'MATCH_REMOVED'
  | 'SCHEDULE_CREATED'
  | 'TIMER_UPDATED'
  | 'BRACKET_UPDATED'
  | 'BRACKET_GENERATED'
  | 'FIELD_UPDATED'
  | 'FIELD_CLAIMED'
  | 'FIELD_RELEASED'
  | 'TOURNAMENT_UPDATED'
  | 'PARTICIPANT_ADDED'
  | 'PARTICIPANT_UPDATED'
  | 'PARTICIPANT_REMOVED'
  | 'TEAM_ADDED'
  | 'TEAM_UPDATED'
  | 'TEAM_REMOVED'
  | 'TEAMS_IMPORTED'
  | 'SETUP_SAVED'
  | 'SETUP_UPDATED'
  | 'SETUP_REMOVED'
  | 'SETUPS_IMPORTED'
  | 'TOURNAMENT_LOADED'
  | 'STANDINGS_UPDATED'
  | 'TIE_DETECTED'
  | 'DECISION_MATCH_CREATED'
  | 'SHOOTOUT_STARTED'
  | 'SHOOTOUT_FINISHED'
  | 'TEAM_ADVANCED'
  | 'TEAM_ELIMINATED'
  | 'QUALIFICATION_UPDATED'
  | 'TOURNAMENT_PHASE_UPDATED'
  | 'GROUP_FROZEN'
  | 'FINAL_PHASE_READY'
  | 'FINAL_PHASE_GENERATED'
  | 'FINAL_RANKING_UPDATED'
  | 'VALIDATION_FAILED'
  | 'SYSTEM';

export interface AppEvent {
  seq: number;
  ts: number;
  type: AppEventType;
  fieldId: FieldId | null;
  matchId: string | null;
  actor: string;
  /**
   * The line as it was written, in English. This is the audit record: it is what
   * the database holds, what the CSV export prints and what a client without the
   * catalogue falls back to.
   */
  message: string;
  /**
   * The same line as a catalogue key plus its values, so every device can read
   * the activity feed in its own language. Absent on rows written before this
   * existed, and on the few lines the engine writes as free text.
   */
  text?: EventText;
  /**
   * Structured values for `text` placeholders and for callers that want the
   * raw facts (ids, scores) instead of the sentence. Only JSON-native scalars
   * go in here (a null reads as "no value yet", e.g. a shootout with no winner
   * decided): events are persisted, replayed and re-rendered, so anything
   * richer would not survive the round trip.
   */
  data?: Record<string, string | number | boolean | null>;
}

/* ------------------------------------------------------------------ */
/* Live state                                                         */
/* ------------------------------------------------------------------ */

/**
 * A whole live tournament parked for one playing field. The app still runs a
 * single tournament at a time; switching swaps one of these into the active
 * slices, so all existing engines keep working unchanged.
 */
export interface FieldRun {
  /** Shared by every field that plays the same tournament. */
  runId: string;
  fieldId: FieldId;
  name: string;
  tournament: Tournament;
  participants: Record<string, Participant>;
  participantOrder: string[];
  matches: Record<string, Match>;
  matchOrder: string[];
  radball: RadballCompetition | null;
  custom: CustomTournamentState | null;
  sourceSetup: SavedTournamentSetup | null;
  /** Which match sat on each of this run's fields when it was parked. */
  fieldMatchIds: Record<string, string | null>;
  savedAt: number;
}

export interface TournamentState {
  tournament: Tournament | null;
  participants: Record<string, Participant>;
  participantOrder: string[];
  matches: Record<string, Match>;
  matchOrder: string[];
  fields: Record<FieldId, FieldState>;
  settings: Settings;
  /** Radball competition model. Null unless format is 'radball'. */
  radball: RadballCompetition | null;
  /**
   * Custom tournament model (groups, tables, published rankings, final
   * places). Null unless format is 'custom-tournament'.
   */
  custom: CustomTournamentState | null;
  /**
   * The host's reusable 2er teams, sorted into age groups. Unlike every other
   * slice this one is *not* cleared when a tournament is created or replaced.
   */
  teamLibrary: TeamLibrary;
  /**
   * Whole tournament setups the host filed for reuse. Also survives creating,
   * replacing and resetting a tournament, for the same reason: the next event
   * of the same kind should not have to be typed again.
   */
  savedTournaments: SavedTournamentLibrary;
  /**
   * The setup this tournament was created from. Kept so a completed event can
   * be filed on the Finished shelf without asking the host to type it again.
   */
  sourceSetup: SavedTournamentSetup | null;
  /** Live tournaments parked per field, plus the one currently swapped in. */
  fieldRuns: Record<string, FieldRun | null>;
  activeFieldId: FieldId | null;
  events: AppEvent[];
  seq: number;
  updatedAt: number;
}

export interface NetworkInfo {
  primaryIp: string | null;
  allIps: { iface: string; address: string; family: string }[];
  port: number;
  url: string | null;
  mdnsName: string;
  /**
   * This machine's own hostname. Advertised so a host who types the PC name
   * rather than the IP gets a working link, and used by the server to decide
   * which `Host` headers are its own.
   */
  hostname: string;
  status: 'CONNECTED' | 'NO_NETWORK_CONNECTION' | 'LOOPBACK_ONLY';
  serverStartedAt: number;
  uptimeSec: number;
  driver: string;
}

/**
 * Read-only view of the outbound Public Sync subsystem. Deliberately separate
 * from `SystemStatus`: the local tournament can be healthy while publishing is
 * disabled, retrying or failing, and the Host must be able to tell the two apart.
 * Never contains the ingestion credential.
 */
export interface PublicSyncStatus {
  enabled: boolean;
  publishing: boolean;
  endpoint: string;
  tournamentId: string;
  tokenSet: boolean;
  /** disabled | idle | sending | ok | retrying | error — UI-local wording. */
  connection: 'disabled' | 'idle' | 'sending' | 'ok' | 'retrying' | 'error';
  lastSuccessAt: number | null;
  lastError: string | null;
  pending: number;
  lastSeq: number;
  lastAckedSeq: number;
}

export interface SystemStatus {
  database: string;
  databasePath: string;
  databaseOk: boolean;
  lastSaveAt: number | null;
  savedCleanly: boolean;
  clients: number;
  clientsByTopic: Record<string, number>;
  messageCount: number;
  eventsStored: number;
  memoryMb: number;
  cpuPercent: number;
  version: string;
  /** Seconds since the host process started. */
  uptimeSec: number;
}

export interface JoinLink {
  purpose:
    | 'general'
    | 'host'
    | `field-${string}`
    | 'display'
    | `display-${string}`
    | 'bracket'
    | 'results';
  label: string;
  description: string;
  url: string;
  /** Only present for control links. Never sent to spectators. */
  token?: string;
  requiresPin: boolean;
  adminOnly: boolean;
}

/* ------------------------------------------------------------------ */
/* Real-time protocol                                                 */
/* ------------------------------------------------------------------ */

/** Everything a client needs and is allowed to see. */
export interface PublicState {
  protocol: number;
  state: TournamentState;
  network: NetworkInfo;
  links: JoinLink[];
  role: Role;
  tokenScope: string | null;
}

export type Role = 'admin' | 'operator' | 'spectator';

export interface Delta {
  seq: number;
  updatedAt: number;
  tournament?: Tournament | null;
  settings?: Settings;
  fields?: FieldState[];
  matches?: Match[];
  participants?: Participant[];
  removedMatchIds?: string[];
  removedParticipantIds?: string[];
  removedFieldIds?: string[];
  events?: AppEvent[];
  network?: NetworkInfo;
  matchOrder?: string[];
  participantOrder?: string[];
  radball?: RadballCompetition | null;
  custom?: CustomTournamentState | null;
  teamLibrary?: TeamLibrary;
  savedTournaments?: SavedTournamentLibrary;
  fieldRuns?: Record<string, FieldRun | null>;
  activeFieldId?: FieldId | null;
}

export type ServerMessage =
  | { t: 'hello'; protocol: number; serverTime: number; role: Role; tokenScope: string | null }
  | { t: 'state'; state: PublicState }
  | { t: 'delta'; delta: Delta }
  | { t: 'timer'; matchId: string; timer: TimerState; serverTime: number }
  | {
      t: 'notify';
      level: 'info' | 'warn' | 'error';
      message: string;
      /** Catalogue key plus values, so the toast reads in the device's language. */
      text?: EventText;
      requestId?: string;
      /** Machine-readable reason, e.g. PIN_REQUIRED, so the client can react. */
      code?: string;
    }
  | {
      t: 'ack';
      requestId: string;
      ok: boolean;
      error?: string;
      code?: string;
      /**
       * Structured per-command outcome for the requesting client, so the UI can
       * word the feedback in its own language (the human-readable `message`
       * travels as a notify, which read-only surfaces may swallow). Set so far
       * by `setup.importFolder`. A client that reads `detail` must treat an ok
       * ack *without* it as a server older than the field -- never as zeros.
       */
      detail?: { imported: number; skipped: number; unreadable: number; folder?: string };
    }
  | { t: 'pong'; serverTime: number };

export interface ClientHelloMessage {
  t: 'hello';
  protocol: number;
  token?: string | null;
  /**
   * Second factor for a control link. Sent only to the host, never stored in
   * the tournament data, and checked server side before the session is allowed
   * to send any command.
   */
  pin?: string | null;
  /** Subscribe to a restricted topic: field:1, field:2, display, bracket, host */
  topic?: string;
  clientLabel?: string;
  /**
   * Downgrade-only hint. The display pages set this so a screen left on a TV
   * literally cannot send a score command, even when it is opened on the host
   * PC itself.
   */
  readOnly?: boolean;
}

export interface ClientCommandMessage {
  t: 'cmd';
  requestId: string;
  action: string;
  /**
   * The raw command arguments as parsed: a `JsonValue` because the frame came
   * out of `JSON.parse`, and narrowed per command by the catalogue validator
   * before anything reads a field of it.
   */
  payload?: JsonValue;
}

export interface ClientResyncMessage {
  t: 'resync';
  requestId?: string;
}

export interface ClientPingMessage {
  t: 'ping';
}

export type ClientMessage =
  | ClientHelloMessage
  | ClientCommandMessage
  | ClientResyncMessage
  | ClientPingMessage;

export const PROTOCOL_VERSION = 2;
