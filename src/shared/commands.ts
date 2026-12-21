/**
 * Command catalogue. Every mutation coming from a browser goes through one of
 * these commands. Each entry declares the permission it needs and validates its
 * own payload shape. Semantic validation (does the match exist, is the field
 * free, ...) happens inside the tournament engine.
 */
import type { FieldId, JsonValue, RadballAgeCategory, TournamentFormat } from './types';
import {
  CLOCK_STYLES,
  DISPLAY_SCREENS,
  INFO_SCREENS,
  INFOS_TARGET,
  PUBLIC_DISPLAY_SCREENS,
  MAX_BREAK_DURATION_SEC,
  MAX_FIELDS,
  MAX_MANUAL_MATCHES,
  MAX_PARTICIPANTS,
  MIN_BREAK_DURATION_SEC,
  MIN_FIELDS,
  isClockStyle,
  isDisplayScreen,
  isFieldId,
  isInfoScreen,
  isPublicDisplayScreen,
  isNumber,
  isRadballAgeCategory,
  isString,
} from './types';
import { RADBALL_FINAL_KEY_UNIVERSE } from './radball10Structure';
import {
  asBool,
  asFieldId,
  asInt,
  asNumber,
  asString,
  invalid,
  isRecord,
  isRecordKeySafe,
  valid,
  type ValidationResult,
} from './protocol';

export type Permission = 'admin' | 'operator' | 'none';

/**
 * Payload shapes are type aliases rather than interfaces on purpose: a command's
 * validated payload is handed on as JSON (it must be assignable to `JsonValue`),
 * and only type aliases get the implicit index signature that allows that.
 */
export type ParticipantInput = {
  name: string;
  team: string | null;
  seed: number | null;
  checkedIn: boolean;
  /** Home field id ('1', '2', ...) or null. Optional, defaults to null. */
  fieldId?: string | null;
  /** The two players of a 2er-Radball team. Required in Radball mode. */
  players?: [string, string] | null;
  /** Logo file name from the host's logos folder. Optional; absent means default. */
  logo?: string | null;
  /** Absent but kept in the draw; its games are awarded 0:5 against it. */
  sick?: boolean;
};

export type RadballGroupInput = {
  name: string;
  teamIndexes: number[];
  qualifies?: number;
  doubleRoundRobin?: boolean;
  fieldId?: string | null;
};

export type RadballCreateInput = {
  ageCategory?: string;
  reducedTime?: boolean;
  minRestMinutes?: number;
  shootoutAttempts?: number;
  groupCount?: number;
  groups?: RadballGroupInput[];
  doubleRoundRobin?: boolean;
  qualifies?: number;
  finalRound?: { topN?: number; mode?: string } | null;
  preset?: string | null;
  /** 10-team format: the host's recommended order for the final phase. */
  finalOrder?: string[] | null;
};

export type CreateTournamentInput = {
  name: string;
  format: TournamentFormat;
  participants: ParticipantInput[];
  thirdPlaceMatch: boolean;
  seeded: boolean;
  seedValue: number | null;
  settings: NullableSettings;
  /** Playing-field display names (1..MAX_FIELDS entries, default: two fields). */
  fieldNames?: string[];
  confirmReplace?: boolean;
  expectedTournamentId?: string | null;
  /** Fields the new event is played on; omitted means all configured fields. */
  fieldIds?: FieldId[];
  /** The wizard's setup, kept so a finished event can be filed on the shelf. */
  sourceSetup?: JsonValue | null;
  /**
   * Manual bracket placement: one entry per bracket slot, each either an index
   * into `participants` or null for a bye. When omitted the bracket is drawn
   * automatically (seeded or random).
   */
  manualOrder?: (number | null)[] | null;
  /** Draw the bracket right after the roster is stored (the wizard's default path). */
  generateBracket: boolean;
  /** Draw the bracket right after the roster is stored (the wizard's default path). */
/**
 * The fixtures of a manual schedule, in the host's own order. Only read when
 * the format is `manual-schedule`; every other format derives its matches from
 * the roster and would ignore this.
 */
manualMatches?: ManualMatchInput[] | null;
  /** Change of ends for a manual schedule. Custom tournaments send it in `custom`. */
  sideChange?: boolean;
/** Radball competition setup. Only used when format is 'radball'. */
radball?: RadballCreateInput | null;
/**
 * Groups, group games and authored rounds. Only read when the format is
 * `custom-tournament`; required for that format.
 */
custom?: CustomCreateInput | null;
}


/**
 * One fixture the host wrote down for a manual schedule.
 *
 * Both sides are indexes into the same `participants` array the rest of the
 * create payload uses -- the same convention as `manualOrder`, because both are
 * answers to "who plays whom" asked before any participant has an id. Neither
 * side may be null: a fixture with a missing side is a bye, and a bye is
 * something the engine hands out, not something a host types.
 */
export type ManualMatchInput = {
  a: number;
  b: number;
  /** Round or stage label, e.g. "Group stage" or "Final". */
  round?: string | null;
  /** Pinned playing field ('1'..'8'), or null to let the host assign later. */
  fieldId?: string | null;
};

/**
 * One authored side of a custom-tournament game, before any participant or
 * match has an id. Like `ManualMatchInput`, everything is an index into the
 * same create payload: a participant index, a group index plus the table place
 * it names, or the flat index of an earlier game whose outcome feeds here.
 */
export type CustomSlotInput =
  | { kind: 'participant'; index: number }
  | { kind: 'group-rank'; groupIndex: number; rank: number }
  | { kind: 'winner-of'; game: number }
  | { kind: 'loser-of'; game: number };

/** One game inside an authored round of a custom tournament. */
export type CustomGameInput = {
  a: CustomSlotInput;
  b: CustomSlotInput;
  /** Present together: this game decides the final ranking (winner first). */
  winnerPlace?: number;
  loserPlace?: number;
};

/** One authored round: a label and the games played in it. */
export type CustomRoundInput = {
  name: string;
  games: CustomGameInput[];
};

/**
 * The whole custom-tournament structure the wizard sends with
 * `tournament.create`. The group games are listed flat ({a, b} participant
 * indexes, like a manual schedule) and always form round 1; every later round
 * arrives as a `CustomRoundInput` with its games' slot references.
 */
export type CustomCreateInput = {
  groups: CustomGroupInput[];
  groupGames: { a: number; b: number }[];
  rounds: CustomRoundInput[];
  /** Swap the two teams after the first half, for every match in this event. */
  sideChange?: boolean;
};

export type CustomGroupInput = {
  name: string;
  /** Indexes into the create payload's `participants` array. */
  teamIndexes: number[];
  /** Pinned playing field ('1'..'8'), or null to leave the games unassigned. */
  fieldId?: string | null;
};

export type NullableSettings = Record<string, JsonValue> | null;

/**
 * A validated command payload: keys the command knows, values as parsed. An
 * absent field reads as `undefined` (a payload is partial by nature), and every
 * present one is a `JsonValue` because the validator narrowed it.
 */
export type CommandPayload = { [key: string]: JsonValue | undefined };

/** A squad as the library stores it, before it becomes a tournament participant. */
export type LibraryTeamInput = {
  name: string;
  club: string | null;
  /** Either name may be empty while the squad's duo is not known yet. */
  players: [string, string];
  ageCategory: RadballAgeCategory;
  /** Logo file name from the host's logos folder, or null for the default. */
  logo: string | null;
};

export interface CommandSpec {
  permission: Permission;
  /** Operator commands are restricted to the field the session owns. */
  fieldScoped: boolean;
  /** Operator commands that do not target a field still need a field scope. */
  validate: (payload: JsonValue | undefined) => ValidationResult<CommandPayload>;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function obj(payload: JsonValue | undefined): CommandPayload {
  return isRecord(payload) ? payload : {};
}

function reqId(payload: CommandPayload, key: string, max = 64): string | null {
  const id = asString(payload[key], max);

  // Ids become record keys (participants, matches, library entries); the one
  // key plain assignment cannot store is refused here, centrally.
  return id && isRecordKeySafe(id) ? id : null;
}

function parseParticipantInput(raw: JsonValue | CommandPayload | undefined): ValidationResult<ParticipantInput> {
  if (isString(raw)) {
    const name = asString(raw, 60);

    if (!name) return invalid('Participant name must be 1-60 characters');

    return valid({ name, team: null, seed: null, checkedIn: true });
  }

  if (!isRecord(raw)) return invalid('Participant must be a string or an object');
  const name = asString(raw.name, 60);

  if (!name) return invalid('Participant name must be 1-60 characters');
  const team = raw.team === undefined || raw.team === null ? null : asString(raw.team, 60);

  if (raw.team !== undefined && raw.team !== null && team === null) {
    return invalid('Participant team must be 1-60 characters');
  }

  let seed: number | null = null;

  if (raw.seed !== undefined && raw.seed !== null && raw.seed !== '') {
    seed = asInt(raw.seed, 1, 4096);

    if (seed === null) return invalid('Participant seed must be a positive integer');
  }

  let checkedIn = true;

  if (raw.checkedIn !== undefined && raw.checkedIn !== null) {
    const b = asBool(raw.checkedIn);

    if (b === null) return invalid('Participant checkedIn must be a boolean');
    checkedIn = b;
  }

  let fieldId: string | null = null;

  if (raw.fieldId !== undefined && raw.fieldId !== null && raw.fieldId !== '') {
    const parsed = String(raw.fieldId);

    if (!isFieldId(parsed)) return invalid('Participant fieldId must be a playing field ("1".."8")');
    fieldId = parsed;
  }

  let players: [string, string] | null = null;

  if (raw.players !== undefined && raw.players !== null) {
    if (!Array.isArray(raw.players) || raw.players.length !== 2) {
      return invalid('A Radball team needs exactly two player names. Use team name, player 1, player 2.');
    }

    const first = asString(raw.players[0], 60);
    const second = asString(raw.players[1], 60);

    if (!first || !second) return invalid('Enter both player names in columns 2 and 3: team name, player 1, player 2.');

    if (first.toLowerCase() === second.toLowerCase()) {
      return invalid('Player 1 and player 2 must be different people.');
    }

    players = [first, second];
  }

  let sick = false;

  if (raw.sick !== undefined && raw.sick !== null) {
    const b = asBool(raw.sick);

    if (b === null) return invalid('Participant sick must be a boolean');
    sick = b;
  }

  return valid({ name, team, seed, checkedIn, fieldId, players, sick, logo: parseLogoName(raw.logo) });
}

function parseParticipantList(raw: JsonValue | CommandPayload | undefined, max: number): ValidationResult<ParticipantInput[]> {
  if (!Array.isArray(raw)) return invalid('participants must be an array');

  if (raw.length > max) return invalid(`Too many participants (max ${max})`);
  const out: ParticipantInput[] = [];

  for (const entry of raw) {
    const parsed = parseParticipantInput(entry);

    if (!parsed.ok) return parsed;
    out.push(parsed.value);
  }

  if (out.length === 0) return invalid('At least one participant is required');

  return valid(out);
}

const RADBALL_AGES = ['U11', 'U13', 'U15', 'U17', 'U19', 'U23', 'ELITE'];

const RADBALL_PRESETS = ['bdr-elite-2025', 'radball-standard-2025', 'radball-10-team'];

/**
 * Parse a list of final-phase keys. Keys rather than match types because there
 * are two semifinals and both are typed `SEMIFINAL` -- one key each, so no match
 * can be scheduled twice or dropped.
 */
function parseFinalKeyOrder(
  raw: JsonValue | undefined,
  max: number,
  allowed: readonly string[] = RADBALL_FINAL_KEY_UNIVERSE,
): ValidationResult<string[] | null> {
  if (raw === undefined || raw === null) return valid(null);

  if (!Array.isArray(raw)) return invalid('finalOrder must be an array');

  if (raw.length > max) return invalid(`finalOrder may list at most ${max} matches`);
  const out: string[] = [];

  for (const entry of raw) {
    const key = asString(entry, 24);

    if (!key || !allowed.includes(key)) {
      return invalid(`finalOrder entries must be one of ${allowed.join(', ')}`);
    }

    if (out.includes(key)) return invalid(`finalOrder lists ${key} twice`);
    out.push(key);
  }

  return valid(out);
}

/**
 * Validate one library squad. Age group is required: filing a team under an age
 * group is the whole point of the library, and a guess is worse than asking.
 * The player pair is not: a squad can be filed before its duo is known, so an
 * absent or half-known pair is stored as it arrived. Only two *given* names
 * have to be two people.
 */
function parseLibraryTeamInput(raw: JsonValue | CommandPayload | undefined): ValidationResult<LibraryTeamInput> {
  if (!isRecord(raw)) return invalid('A team must be an object');
  const name = asString(raw.name, 60);

  if (!name) return invalid('Team name must be 1-60 characters');
  let club: string | null = null;

  if (raw.club !== undefined && raw.club !== null && String(raw.club).trim() !== '') {
    club = asString(raw.club, 60);

    if (club === null) return invalid('The club must be 60 characters or fewer');
  }

  let players: [string, string] = ['', ''];

  if (raw.players !== undefined && raw.players !== null) {
    if (!Array.isArray(raw.players) || raw.players.length !== 2) {
      return invalid('Players must be a pair of names, or left out: team, club, player 1, player 2.');
    }

    for (const value of [raw.players[0], raw.players[1]]) {
      if (value !== undefined && value !== null && !isString(value)) {
        return invalid('Player names must be text.');
      }
    }

    // Not `asString`: it reads an empty cell and a too-long name as the same
    // null, and a too-long name must be refused, not quietly dropped.
    const first = isString(raw.players[0]) ? raw.players[0].trim() : '';
    const second = isString(raw.players[1]) ? raw.players[1].trim() : '';

    if (first.length > 60 || second.length > 60) {
      return invalid('Player names must be 60 characters or fewer.');
    }

    if (first && second && first.toLowerCase() === second.toLowerCase()) {
      return invalid('Player 1 and player 2 must be different people.');
    }

    players = [first, second];
  }

  if (!isRadballAgeCategory(raw.ageCategory)) {
    return invalid(`ageCategory must be one of ${RADBALL_AGES.join(', ')}`);
  }

  return valid({ name, club, players, ageCategory: raw.ageCategory, logo: parseLogoName(raw.logo) });
}

/**
 * A logo is a bare file name from the host's own logos folder.
 *
 * Only a name is accepted, and only one without a path in it: the browser could
 * otherwise ask the host to store `../../../access.json` as a team's crest and
 * learn its contents through an `<img>` request. The server would refuse to
 * serve it, but the value would sit in the backup file and the roster, so it is
 * refused here where the host gets told why.
 */
export function parseLogoName(raw: JsonValue | CommandPayload | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();

  if (!value) return null;

  if (value.length > 120) return null;

  if (/[\\/]/.test(value) || value === '.' || value === '..') return null;

  // Same extension set the logos folder serves, so an unrenderable crest is
  // caught by the host rather than by a broken image on the projector.
  if (!/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(value)) return null;

  return value;
}

function parseLibraryTeamList(raw: JsonValue | CommandPayload | undefined, max: number): ValidationResult<LibraryTeamInput[]> {
  if (!Array.isArray(raw)) return invalid('teams must be an array');

  if (raw.length > max) return invalid(`Too many teams (max ${max})`);
  const out: LibraryTeamInput[] = [];

  for (const entry of raw) {
    const parsed = parseLibraryTeamInput(entry);

    if (!parsed.ok) return parsed;
    out.push(parsed.value);
  }

  return valid(out);
}

/**
 * Validate the Radball competition setup that travels inside
 * `tournament.create`. Returns null when no Radball setup was supplied.
 */
function parseRadballCreate(raw: JsonValue | CommandPayload | undefined, teamCount: number): ValidationResult<RadballCreateInput | null> {
  if (raw === undefined || raw === null) return valid(null);

  if (!isRecord(raw)) return invalid('radball must be an object');
  const out: RadballCreateInput = {};

  if (raw.ageCategory !== undefined) {
    const age = asString(raw.ageCategory, 8);

    if (!age || !RADBALL_AGES.includes(age.toUpperCase())) {
      return invalid('ageCategory must be U11, U13, U15, U17, U19, U23 or ELITE');
    }

    out.ageCategory = age.toUpperCase();
  }

  for (const key of ['reducedTime', 'doubleRoundRobin'] as const) {
    if (raw[key] !== undefined) {
      const b = asBool(raw[key]);

      if (b === null) return invalid(`${key} must be a boolean`);
      out[key] = b;
    }
  }

  if (raw.minRestMinutes !== undefined) {
    const minutes = asInt(raw.minRestMinutes, 0, 240);

    if (minutes === null) return invalid('minRestMinutes must be 0..240');
    out.minRestMinutes = minutes;
  }

  if (raw.shootoutAttempts !== undefined) {
    const attempts = asInt(raw.shootoutAttempts, 2, 10);

    if (attempts === null) return invalid('shootoutAttempts must be 2..10');
    out.shootoutAttempts = attempts;
  }

  if (raw.groupCount !== undefined) {
    const count = asInt(raw.groupCount, 1, 8);

    if (count === null) return invalid('groupCount must be 1..8');
    out.groupCount = count;
  }

  if (raw.qualifies !== undefined) {
    const places = asInt(raw.qualifies, 0, 16);

    if (places === null) return invalid('qualifies must be 0..16');
    out.qualifies = places;
  }

  if (raw.groups !== undefined) {
    if (!Array.isArray(raw.groups) || raw.groups.length === 0 || raw.groups.length > 8) {
      return invalid('groups must list 1..8 groups');
    }

    const groups: RadballGroupInput[] = [];
    const seen = new Set<number>();

    for (const entry of raw.groups) {
      if (!isRecord(entry)) return invalid('Every group must be an object');
      const groupName = asString(entry.name, 24) ?? `Group ${groups.length + 1}`;

      if (!Array.isArray(entry.teamIndexes) || entry.teamIndexes.length < 2) {
        return invalid(`Group ${groupName} needs at least 2 teams`);
      }

      const teamIndexes: number[] = [];

      for (const rawIndex of entry.teamIndexes) {
        const index = asInt(rawIndex, 0, teamCount - 1);

        if (index === null) return invalid(`Group ${groupName} references an unknown team`);

        if (seen.has(index)) return invalid('Each team can only play in one group');
        seen.add(index);
        teamIndexes.push(index);
      }

      const group: RadballGroupInput = { name: groupName, teamIndexes };

      if (entry.qualifies !== undefined) {
        const places = asInt(entry.qualifies, 0, teamIndexes.length);

        if (places === null) return invalid(`Group ${groupName} qualifies must be 0..${teamIndexes.length}`);
        group.qualifies = places;
      }

      if (entry.doubleRoundRobin !== undefined) {
        const b = asBool(entry.doubleRoundRobin);

        if (b === null) return invalid(`Group ${groupName} doubleRoundRobin must be a boolean`);
        group.doubleRoundRobin = b;
      }

      if (entry.fieldId !== undefined && entry.fieldId !== null) {
        const fieldId = String(entry.fieldId);

        if (!isFieldId(fieldId)) return invalid(`Group ${groupName} fieldId must be a playing field ("1".."8")`);
        group.fieldId = fieldId;
      }

      groups.push(group);
    }

    out.groups = groups;
  }

  if (raw.finalRound !== undefined && raw.finalRound !== null) {
    if (!isRecord(raw.finalRound)) return invalid('finalRound must be an object');
    const mode = raw.finalRound.mode === undefined ? 'round-robin' : asString(raw.finalRound.mode, 24);

    if (mode !== 'round-robin' && mode !== 'ranking-matches') {
      return invalid('finalRound.mode must be round-robin or ranking-matches');
    }

    const finalRound: NonNullable<RadballCreateInput['finalRound']> = { mode };

    if (raw.finalRound.topN !== undefined) {
      const topN = asInt(raw.finalRound.topN, 2, 16);

      if (topN === null) return invalid('finalRound.topN must be 2..16');
      finalRound.topN = topN;
    }

    out.finalRound = finalRound;
  }

  if (raw.preset !== undefined && raw.preset !== null) {
    const preset = asString(raw.preset, 32);

    if (!preset || !RADBALL_PRESETS.includes(preset)) {
      return invalid('Unknown Radball preset');
    }

    out.preset = preset;
  }

  const finalOrder = parseFinalKeyOrder(raw.finalOrder, RADBALL_FINAL_KEY_UNIVERSE.length);

  if (!finalOrder.ok) return finalOrder;

  if (finalOrder.value) out.finalOrder = finalOrder.value;

  return valid(out);
}

/**
 * Parse the fixture list of a manual schedule against the roster it will be
 * played by.
 *
 * Every side is checked against the participant count rather than against
 * created participants: the fixtures arrive in the same payload as the roster,
 * so there is nothing to look them up in yet. The one rule that is not a range
 * check is that the two sides differ -- a team cannot be scheduled against
 * itself, and the engine would refuse the match it produced.
 */
function parseManualMatches(
  raw: JsonValue | undefined,
  participantCount: number,
  fieldCount: number | null,
): ValidationResult<ManualMatchInput[] | null> {
  if (raw === undefined || raw === null) return valid(null);

  if (!Array.isArray(raw)) return invalid('manualMatches must be an array');

  if (raw.length > MAX_MANUAL_MATCHES) {
    return invalid(`A manual schedule holds at most ${MAX_MANUAL_MATCHES} matches`);
  }

  const out: ManualMatchInput[] = [];

  for (const entry of raw) {
    if (!isRecord(entry)) return invalid('Every manual match must be an object');
    const a = asInt(entry.a, 0, participantCount - 1);
    const b = asInt(entry.b, 0, participantCount - 1);

    if (a === null || b === null) {
      return invalid('A manual match needs both sides filled in from the roster');
    }

    if (a === b) return invalid('A team cannot be scheduled against itself');
    let round: string | null = null;

    if (entry.round !== undefined && entry.round !== null && String(entry.round).trim() !== '') {
      round = asString(entry.round, 24);

      if (round === null) return invalid('A round name must be 1-24 characters');
    }

    let fieldId: string | null = null;

    if (entry.fieldId !== undefined && entry.fieldId !== null && String(entry.fieldId).trim() !== '') {
      const parsed = String(entry.fieldId);

      if (!isFieldId(parsed)) return invalid('A match can only be pinned to a playing field ("1".."8")');

      // Named here rather than engine-side so the host hears about it while the
      // wizard is still open, with the roster in front of them.
      if (fieldCount !== null && Number(parsed) > fieldCount) {
        return invalid(`A match is pinned to field ${parsed}, but only ${fieldCount} fields are created`);
      }

      fieldId = parsed;
    }

    const fixture: ManualMatchInput = { a, b };

    if (round) fixture.round = round;

    if (fieldId) fixture.fieldId = fieldId;
    out.push(fixture);
  }

  return valid(out);
}

/** Group count of a custom tournament. Groups are hand-built, not derived. */
const MAX_CUSTOM_GROUPS = 8;

/** Authored rounds of a custom tournament -- a season's worth of placements. */
const MAX_CUSTOM_ROUNDS = 64;

/** Highest final place a placement game can award. */
const MAX_CUSTOM_PLACE = 64;

/**
 * Parse the whole custom-tournament structure against the roster and the field
 * setup it will be played with.
 *
 * Everything is range-checked here rather than engine-side so the host hears
 * about a typo while the wizard is still open: group membership, group-game
 * pairings, and every slot reference -- which is checked against the flat game
 * order (group games first, then the rounds' games in authored sequence),
 * because a dangling reference would otherwise surface as a mid-apply error
 * after the previous tournament has already been replaced.
 */
function parseCustomTournament(
  raw: JsonValue | undefined,
  participantCount: number,
  fieldCount: number | null,
): ValidationResult<CustomCreateInput | null> {
  if (raw === undefined || raw === null) return valid(null);

  if (!isRecord(raw)) return invalid('custom must be an object');

  // Groups -------------------------------------------------------------
  if (!Array.isArray(raw.groups)) return invalid('custom.groups must be an array');

  if (raw.groups.length === 0) return invalid('A custom tournament needs at least one group');

  if (raw.groups.length > MAX_CUSTOM_GROUPS) {
    return invalid(`A custom tournament holds at most ${MAX_CUSTOM_GROUPS} groups`);
  }

  const groups: CustomGroupInput[] = [];
  const membership = new Map<number, number>();

  for (const [groupIndex, entry] of raw.groups.entries()) {
    if (!isRecord(entry)) return invalid('Every group must be an object');
    const name = asString(entry.name, 24);

    if (!name) return invalid('A group name must be 1-24 characters');

    if (!Array.isArray(entry.teamIndexes)) return invalid(`Group "${name}" needs a team list`);

    if (entry.teamIndexes.length < 2) return invalid(`Group "${name}" needs at least 2 teams`);

    const teamIndexes: number[] = [];

    for (const rawIndex of entry.teamIndexes) {
      const index = asInt(rawIndex, 0, participantCount - 1);

      if (index === null) return invalid(`Group "${name}" lists a team that is not in the roster`);

      if (membership.has(index)) {
        return invalid(`Roster #${index + 1} is sorted into two groups -- every team plays in exactly one`);
      }

      membership.set(index, groupIndex);
      teamIndexes.push(index);
    }

    let fieldId: string | null = null;

    if (entry.fieldId !== undefined && entry.fieldId !== null && String(entry.fieldId).trim() !== '') {
      const parsedField = String(entry.fieldId);

      if (!isFieldId(parsedField)) return invalid('A group can only be pinned to a playing field ("1".."8")');

      if (fieldCount !== null && Number(parsedField) > fieldCount) {
        return invalid(`Group "${name}" is pinned to field ${parsedField}, but only ${fieldCount} fields are created`);
      }

      fieldId = parsedField;
    }

    const group: CustomGroupInput = { name, teamIndexes };

    if (fieldId) group.fieldId = fieldId;
    groups.push(group);
  }

  if (membership.size !== participantCount) {
    return invalid('Every participant must be sorted into exactly one group');
  }

  // Group games --------------------------------------------------------
  if (!Array.isArray(raw.groupGames)) return invalid('custom.groupGames must be an array');

  const groupGames: { a: number; b: number }[] = [];
  let totalGames = 0;

  for (const entry of raw.groupGames) {
    if (!isRecord(entry)) return invalid('Every group game must be an object');
    const a = asInt(entry.a, 0, participantCount - 1);
    const b = asInt(entry.b, 0, participantCount - 1);

    if (a === null || b === null) return invalid('A group game needs both sides filled in from the roster');

    if (a === b) return invalid('A team cannot be scheduled against itself');

    if (membership.get(a) !== membership.get(b)) {
      return invalid('A group game must be between two teams of the same group');
    }

    groupGames.push({ a, b });
    totalGames += 1;
  }

  // Rounds and their slot references ------------------------------------
  if (!Array.isArray(raw.rounds)) return invalid('custom.rounds must be an array');

  if (raw.rounds.length > MAX_CUSTOM_ROUNDS) {
    return invalid(`A custom tournament holds at most ${MAX_CUSTOM_ROUNDS} rounds`);
  }

  // Outcome references resolve against the flat game order: the group games,
  // then every authored game in sequence. A group game has no "winner feeds
  // on" outcome a later round could take -- a level group game is a legal
  // draw, so its winner may simply not exist; groups hand on teams through
  // their published places instead.
  const isGroupGame: boolean[] = groupGames.map(() => true);
  const winnerClaim = new Map<number, number>();
  const loserClaim = new Map<number, number>();
  const placesSeen = new Set<number>();
  const rounds: CustomRoundInput[] = [];

  const parseSlot = (rawSlot: JsonValue | undefined, flatIndex: number): ValidationResult<CustomSlotInput> => {
    const label = `#${flatIndex + 1}`;

    if (!isRecord(rawSlot)) return invalid(`Game ${label}: each side must name a team, a group place or an earlier game's outcome`);

    const kind = asString(rawSlot.kind, 16);

    if (kind === 'participant') {
      const index = asInt(rawSlot.index, 0, participantCount - 1);

      if (index === null) return invalid(`Game ${label}: the side names a team that is not in the roster`);

      return valid({ kind: 'participant', index });
    }

    if (kind === 'group-rank') {
      const groupIndex = asInt(rawSlot.groupIndex, 0, groups.length - 1);

      if (groupIndex === null) return invalid(`Game ${label}: the side names a group that does not exist`);

      const group = groups[groupIndex];

      if (!group) return invalid(`Game ${label}: the side names a group that does not exist`);

      const rank = asInt(rawSlot.rank, 1, group.teamIndexes.length);

      if (rank === null) {
        return invalid(`Game ${label}: group "${group.name}" only has ${group.teamIndexes.length} teams`);
      }

      return valid({ kind: 'group-rank', groupIndex, rank });
    }

    if (kind === 'winner-of' || kind === 'loser-of') {
      const game = asInt(rawSlot.game, 0, flatIndex - 1);

      if (game === null) return invalid(`Game ${label}: an outcome can only be taken from an earlier game`);

      if (isGroupGame[game]) {
        return invalid(`Game ${label}: a group game has no winner to hand on -- take a group place instead`);
      }

      const claims = kind === 'winner-of' ? winnerClaim : loserClaim;
      const existing = claims.get(game);

      if (existing !== undefined) {
        const what = kind === 'winner-of' ? 'winner' : 'loser';

        return invalid(`Game ${label}: game #${game + 1}'s ${what} already feeds game #${existing + 1}`);
      }

      claims.set(game, flatIndex);

      return valid(kind === 'winner-of' ? { kind: 'winner-of', game } : { kind: 'loser-of', game });
    }

    return invalid(`Game ${label}: each side must name a team, a group place or an earlier game's outcome`);
  };

  for (const roundEntry of raw.rounds) {
    if (!isRecord(roundEntry)) return invalid('Every round must be an object');
    const roundName = asString(roundEntry.name, 24);

    if (!roundName) return invalid('A round needs a name of 1-24 characters');

    if (!Array.isArray(roundEntry.games)) return invalid(`Round "${roundName}" needs a game list`);

    const games: CustomGameInput[] = [];

    for (const entry of roundEntry.games) {
      const flatIndex = groupGames.length + rounds.reduce((sum, round) => sum + round.games.length, 0) + games.length;
      const label = `#${flatIndex + 1}`;

      if (!isRecord(entry)) return invalid(`Every game in round "${roundName}" must be an object`);

      const a = parseSlot(entry.a, flatIndex);

      if (!a.ok) return a;

      const b = parseSlot(entry.b, flatIndex);

      if (!b.ok) return b;

      if (JSON.stringify(a.value) === JSON.stringify(b.value)) {
        return invalid(`Game ${label}: the two sides are the same reference`);
      }

      let winnerPlace: number | null = null;
      let loserPlace: number | null = null;

      if (entry.winnerPlace !== undefined && entry.winnerPlace !== null) {
        winnerPlace = asInt(entry.winnerPlace, 1, MAX_CUSTOM_PLACE);

        if (winnerPlace === null) return invalid(`Game ${label}: the winner's place must be 1-${MAX_CUSTOM_PLACE}`);
      }

      if (entry.loserPlace !== undefined && entry.loserPlace !== null) {
        loserPlace = asInt(entry.loserPlace, 1, MAX_CUSTOM_PLACE);

        if (loserPlace === null) return invalid(`Game ${label}: the loser's place must be 1-${MAX_CUSTOM_PLACE}`);
      }

      if ((winnerPlace === null) !== (loserPlace === null)) {
        return invalid(`Game ${label}: a placement game decides a place for the winner and for the loser`);
      }

      if (winnerPlace !== null && loserPlace !== null) {
        if (winnerPlace >= loserPlace) {
          return invalid(`Game ${label}: the winner takes the better place (winner 9th, loser 10th)`);
        }

        if (placesSeen.has(winnerPlace) || placesSeen.has(loserPlace)) {
          return invalid(`Game ${label}: two games cannot decide the same final place`);
        }

        placesSeen.add(winnerPlace);
        placesSeen.add(loserPlace);
      }

      const game: CustomGameInput = { a: a.value, b: b.value };

      if (winnerPlace !== null && loserPlace !== null) {
        game.winnerPlace = winnerPlace;
        game.loserPlace = loserPlace;
      }

      games.push(game);
      isGroupGame.push(false);
      totalGames += 1;
    }

    rounds.push({ name: roundName, games });
  }

  if (totalGames > MAX_MANUAL_MATCHES) {
    return invalid(`A custom tournament holds at most ${MAX_MANUAL_MATCHES} games`);
  }

  let sideChange = false;

  if (raw.sideChange !== undefined) {
    const parsedSideChange = asBool(raw.sideChange);

    if (parsedSideChange === null) return invalid('custom.sideChange must be a boolean');
    sideChange = parsedSideChange;
  }

  return valid({ groups, groupGames, rounds, sideChange });
}

/* ------------------------------------------------------------------ */
/* Catalogue                                                          */
/* ------------------------------------------------------------------ */

export const COMMANDS = {
  'match.score': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const side = asString(p.side, 1);

      if (side !== 'A' && side !== 'B') return invalid('side must be "A" or "B"');
      const delta = asInt(p.delta, -99, 99);

      if (delta === null || delta === 0) return invalid('delta must be a non-zero integer');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');
      const matchId = p.matchId === undefined ? undefined : reqId(p, 'matchId');
      const note = p.note === undefined ? undefined : asString(p.note, 120);

      return valid({ side, delta, fieldId, matchId, note });
    },
  },
  'match.setTimer': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const out: CommandPayload = {};
      out.matchId = matchId;

      if (p.mode !== undefined) {
        if (p.mode !== 'down' && p.mode !== 'up') return invalid('mode must be down or up');
        out.mode = p.mode;
      }

      if (p.durationSec !== undefined) {
        const d = asNumber(p.durationSec, 1, 24 * 60 * 60);

        if (d === null) return invalid('durationSec must be 1..86400');
        out.durationSec = d;
      }

      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');
      out.fieldId = fieldId;

      return valid(out);
    },
  },
  'match.start': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  'match.pause': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      return valid({ matchId, fieldId });
    },
  },
  'match.resume': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      return valid({ matchId, fieldId });
    },
  },
  'match.startSecondHalf': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  'match.endPause': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  'match.endHalf': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  /**
   * Change the two teams' on-screen sides without touching their scores. Only
   * custom-tournament matches carry the side-change metadata this toggles.
   */
  'match.swapSides': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  'break.toggle': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && fieldId === undefined) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  /** The clock at halftime shows the break, so editing it sets the break's remaining time. */
  'break.setTime': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const remainingSec = asNumber(p.remainingSec, MIN_BREAK_DURATION_SEC, MAX_BREAK_DURATION_SEC);

      if (remainingSec === null) {
        return invalid(`remainingSec must be ${MIN_BREAK_DURATION_SEC}..${MAX_BREAK_DURATION_SEC}`);
      }

      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      if (p.fieldId !== undefined && !fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, remainingSec, fieldId });
    },
  },
  'match.reset': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      return valid({ matchId, fieldId });
    },
  },
  'match.undo': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      return valid({ matchId, fieldId });
    },
  },
  'match.redo': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);

      return valid({ matchId, fieldId });
    },
  },
  'match.correct': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const scoreA = asInt(p.scoreA, 0, 100000);
      const scoreB = asInt(p.scoreB, 0, 100000);

      if (scoreA === null || scoreB === null) return invalid('scoreA and scoreB must be 0..100000');
      const note = p.note === undefined ? undefined : asString(p.note, 200);

      return valid({ matchId, scoreA, scoreB, note });
    },
  },
  'match.finish': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = p.fieldId === undefined ? undefined : asFieldId(p.fieldId);
      const force = p.force === undefined ? false : asBool(p.force);

      if (force === null) return invalid('force must be a boolean');
      const winner = p.winner;

      if (winner !== undefined && winner !== null && winner !== 'A' && winner !== 'B') {
        return invalid('winner must be "A", "B" or null');
      }

      return valid({ matchId, fieldId, force, winner: winner ?? null });
    },
  },
  'match.cancel': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      return valid({ matchId });
    },
  },
  'match.assign': {
    // A field operator may move a queued match onto any field from their panel;
    // only spectators are kept out. The desk still has the same buttons.
    permission: 'operator',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const fieldId = asFieldId(p.fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ matchId, fieldId });
    },
  },
  'match.unassign': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const fieldId = asFieldId(p.fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ fieldId });
    },
  },
  'match.swapFields': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      // With two fields the pair defaults to 1/2; with more fields the host
      // picks which two fields trade their matches.
      const fieldA = p.fieldA === undefined ? '1' : asFieldId(p.fieldA);
      const fieldB = p.fieldB === undefined ? '2' : asFieldId(p.fieldB);

      if (!fieldA || !fieldB) return invalid('fieldA and fieldB must be playing fields ("1".."8")');

      if (fieldA === fieldB) return invalid('fieldA and fieldB must be different fields');

      return valid({ fieldA, fieldB });
    },
  },
  'match.autoAssign': {
    permission: 'admin',
    fieldScoped: false,
    validate: () => valid({}),
  },
  'match.setParticipants': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const a = p.participantAId === null || p.participantAId === undefined ? null : asString(p.participantAId, 64);
      const b = p.participantBId === null || p.participantBId === undefined ? null : asString(p.participantBId, 64);

      return valid({ matchId, participantAId: a, participantBId: b });
    },
  },
  'match.reorder': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!Array.isArray(p.matchIds)) return invalid('matchIds must be an array');

      if (p.matchIds.length > 512) return invalid('Too many matches');
      const ids: string[] = [];

      for (const raw of p.matchIds) {
        const id = asString(raw, 64);

        if (!id) return invalid('Every match id must be a non-empty string');
        ids.push(id);
      }

      if (new Set(ids).size !== ids.length) return invalid('Duplicate match ids');

      return valid({ matchIds: ids });
    },
  },
  /**
   * Write one more fixture into a manual schedule.
   *
   * The whole point of the manual format is that the schedule is whatever the
   * host says it is, so the list has to be extendable while the event runs --
   * a late entry, a best-of-three the host only decided on that morning. The
   * engine refuses it for the derived formats: their matches are a consequence
   * of the draw, and adding one by hand would leave a bracket whose tree and
   * whose fixtures disagree.
   */
  'match.add': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      const participantAId = p.participantAId === null || p.participantAId === undefined
        ? null
        : asString(p.participantAId, 64);

      const participantBId = p.participantBId === null || p.participantBId === undefined
        ? null
        : asString(p.participantBId, 64);

      if (!participantAId || !participantBId) {
        return invalid('participantAId and participantBId are required');
      }

      if (participantAId === participantBId) {
        return invalid('A team cannot play against itself');
      }

      const out: CommandPayload = {};
      out.participantAId = participantAId;
      out.participantBId = participantBId;

      if (p.roundName !== undefined && p.roundName !== null && String(p.roundName).trim() !== '') {
        const roundName = asString(p.roundName, 24);

        if (!roundName) return invalid('A round name must be 1-24 characters');
        out.roundName = roundName;
      }

      if (p.fieldId !== undefined && p.fieldId !== null && String(p.fieldId).trim() !== '') {
        const fieldId = asFieldId(p.fieldId);

        if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');
        out.fieldId = fieldId;
      }

      return valid(out);
    },
  },
  /**
   * Take one fixture back out of a manual schedule.
   *
   * Refused by the engine for a match that is already running: an operator
   * holding a live clock on that fixture is the one state a schedule edit must
   * not reach underneath.
   */
  'match.remove': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      return valid({ matchId });
    },
  },
  /**
   * Settle a level group table in a custom tournament with a 4-metre shootout.
   * The engine refuses a pair that is no longer open, so a stale host screen
   * cannot rewrite an already published ranking.
   */
  'custom.tieBreak': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const groupId = reqId(p, 'groupId');
      const winnerId = reqId(p, 'winnerId');
      const loserId = reqId(p, 'loserId');

      if (!groupId || !winnerId || !loserId) return invalid('A group and both teams are required');

      if (winnerId === loserId) return invalid('The winner and the loser must be different teams');

      return valid({ groupId, winnerId, loserId });
    },
  },
  /**
   * Change the team order of one group table from the Results tab. `teamIds`
   * must name every team of the group once; null returns to the automatic
   * order computed from the results.
   */
  'standings.order': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const groupId = reqId(p, 'groupId');

      if (!groupId) return invalid('A group is required');

      if (p.teamIds === null) return valid({ groupId, teamIds: null });

      if (!Array.isArray(p.teamIds)) return invalid('teamIds must be an array or null');

      if (p.teamIds.length > 512) return invalid('Too many teams');
      const teamIds: string[] = [];

      for (const raw of p.teamIds) {
        const id = asString(raw, 64);

        if (!id) return invalid('Every team id must be a non-empty string');
        teamIds.push(id);
      }

      if (new Set(teamIds).size !== teamIds.length) return invalid('Duplicate team ids');

      return valid({ groupId, teamIds });
    },
  },
  /**
   * Record a Verlängerung on a level match. Available on every game, not just
   * custom placement games; the engine checks the level score and single use.
   */
  'match.recordOvertime': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const extraA = asInt(p.extraA, 0, 99);
      const extraB = asInt(p.extraB, 0, 99);

      if (extraA === null || extraB === null) return invalid('Extra-time goals must be whole numbers from 0 to 99');

      return valid({ matchId, extraA, extraB });
    },
  },
  /** Mark a shootout from the field card; the board score is the extra score. */
  'match.recordShootout': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      return valid({ matchId });
    },
  },
  /** Finish a level game by picking the 4-metre shootout winner on the field card. */
  'match.shootoutDecision': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');
      const winner = p.winner;

      if (!matchId) return invalid('matchId is required');

      if (winner !== 'A' && winner !== 'B') return invalid('winner must be A or B');

      return valid({ matchId, winner });
    },
  },
  /** Reopen a finished draw and play one extra half instead of typing its goals. */
  'match.startOvertime': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      return valid({ matchId });
    },
  },
  /** Older name for the same Verlängerung command, kept for saved control links. */
  'custom.placementOvertime': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const extraA = asInt(p.extraA, 0, 99);
      const extraB = asInt(p.extraB, 0, 99);

      if (extraA === null || extraB === null) return invalid('Extra-time goals must be whole numbers from 0 to 99');

      return valid({ matchId, extraA, extraB });
    },
  },
  /** Rename the round or stage a manual fixture belongs to. */
  'match.setRoundName': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      if (p.roundName === undefined || p.roundName === null || String(p.roundName).trim() === '') {
        return invalid('A round name must be 1-24 characters');
      }

      const roundName = asString(p.roundName, 24);

      if (!roundName) return invalid('A round name must be 1-24 characters');

      return valid({ matchId, roundName });
    },
  },
  'match.ready': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const ready = asBool(p.ready);

      if (ready === null) return invalid('ready must be a boolean');

      return valid({ matchId, ready });
    },
  },
  'field.claim': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const fieldId = asFieldId(p.fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');
      const force = p.force === undefined ? false : asBool(p.force);

      if (force === null) return invalid('force must be a boolean');

      return valid({ fieldId, force });
    },
  },
  'field.release': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const fieldId = asFieldId(p.fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');
      const force = p.force === undefined ? false : asBool(p.force);

      if (force === null) return invalid('force must be a boolean');

      return valid({ fieldId, force });
    },
  },
  'field.rename': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const fieldId = asFieldId(p.fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');
      const name = asString(p.name, 24);

      if (!name) return invalid('name must be 1-24 characters');

      return valid({ fieldId, name });
    },
  },
  /**
   * Remove one playing field by position. The engine deletes that field and
   * moves every later field down one, which is what "remove the selected
   * field" means when field ids are positions.
   */
  'field.remove': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const fieldId = asFieldId(obj(payload).fieldId);

      if (!fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ fieldId });
    },
  },
  'participant.add': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const parsed = parseParticipantInput(obj(payload));

      if (!parsed.ok) return parsed;

      return valid({ ...parsed.value });
    },
  },
  'participant.update': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const id = reqId(p, 'id');

      if (!id) return invalid('id is required');
      const out: CommandPayload = {};
      out.id = id;

      if (p.name !== undefined) {
        const name = asString(p.name, 60);

        if (!name) return invalid('name must be 1-60 characters');
        out.name = name;
      }

      if (p.team !== undefined) {
        if (p.team === null || p.team === '') out.team = null;
        else {
          const team = asString(p.team, 60);

          if (!team) return invalid('team must be 1-60 characters or null');
          out.team = team;
        }
      }

      if (p.seed !== undefined) {
        if (p.seed === null || p.seed === '') out.seed = null;
        else {
          const seed = asInt(p.seed, 1, 4096);

          if (seed === null) return invalid('seed must be a positive integer or null');
          out.seed = seed;
        }
      }

      if (p.checkedIn !== undefined) {
        const b = asBool(p.checkedIn);

        if (b === null) return invalid('checkedIn must be a boolean');
        out.checkedIn = b;
      }

      if (p.sick !== undefined) {
        const b = asBool(p.sick);

        if (b === null) return invalid('sick must be a boolean');
        out.sick = b;
      }

      if (p.fieldId !== undefined) {
        if (p.fieldId === null || p.fieldId === '') out.fieldId = null;
        else {
          const fieldId = String(p.fieldId);

          if (!isFieldId(fieldId)) return invalid('fieldId must be a playing field ("1".."8") or null');
          out.fieldId = fieldId;
        }
      }

      if (p.players !== undefined) {
        if (p.players === null) out.players = null;
        else {
          if (!Array.isArray(p.players) || p.players.length !== 2) {
            return invalid('A Radball team needs exactly two player names. Use team name, player 1, player 2.');
          }

          const first = asString(p.players[0], 60);
          const second = asString(p.players[1], 60);

          if (!first || !second) return invalid('Enter both player names in columns 2 and 3: team name, player 1, player 2.');

          if (first.toLowerCase() === second.toLowerCase()) {
            return invalid('Player 1 and player 2 must be different people.');
          }

          out.players = [first, second];
        }
      }

      // The engine applies a logo patch, so it has to survive validation: a
      // logo-only update would otherwise die with "No changes supplied" and a
      // mixed patch would silently drop the crest.
      if (p.logo !== undefined) out.logo = parseLogoName(p.logo);

      if (Object.keys(out).length < 2) return invalid('No changes supplied');

      return valid(out);
    },
  },
  'participant.remove': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const id = reqId(obj(payload), 'id');

      if (!id) return invalid('id is required');

      return valid({ id });
    },
  },
  'participant.import': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const parsed = parseParticipantList(p.participants, MAX_PARTICIPANTS);

      if (!parsed.ok) return parsed;
      const mode = p.mode === undefined ? 'append' : asString(p.mode, 16);

      if (mode !== 'append' && mode !== 'replace') return invalid('mode must be append or replace');

      return valid({ participants: parsed.value, mode });
    },
  },
  'participant.reorder': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!Array.isArray(p.ids)) return invalid('ids must be an array');

      if (p.ids.length > 512) return invalid('Too many ids');
      const ids: string[] = [];

      for (const raw of p.ids) {
        const id = asString(raw, 64);

        if (!id) return invalid('Every id must be a non-empty string');
        ids.push(id);
      }

      if (new Set(ids).size !== ids.length) return invalid('Duplicate ids');

      return valid({ ids });
    },
  },
  'tournament.create': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const name = asString(p.name, 80);

      if (!name) return invalid('Tournament name must be 1-80 characters');

      const format =
        p.format === undefined ? 'single-elimination' : asString(p.format, 32);

      if (
        format !== 'single-elimination' &&
        format !== 'double-elimination' &&
        format !== 'radball' &&
        format !== 'manual-schedule' &&
        format !== 'custom-tournament'
      ) {
        return invalid('format must be single-elimination, double-elimination, radball, manual-schedule or custom-tournament');
      }

      const parsed = parseParticipantList(p.participants, MAX_PARTICIPANTS);

      if (!parsed.ok) return parsed;

      if (format === 'radball' && parsed.value.length < 3) {
        return invalid('A Radball competition needs at least 3 teams. Enter one team per line: team name, player 1, player 2.');
      }

      if (format !== 'radball' && parsed.value.length < 2) {
        return invalid('At least 2 participants are required');
      }

      if (format === 'radball') {
        const teamNames = new Set<string>();
        const people = new Set<string>();

        for (const entry of parsed.value) {
          if (!entry.players) return invalid(`Team "${entry.name}" needs exactly two player names. Use team name, player 1, player 2.`);
          const field = entry.fieldId ? `Field ${entry.fieldId}` : 'The unassigned roster';
          const scope = entry.fieldId ?? '';
          const teamKey = `${scope}|${entry.name.toLowerCase()}`;

          if (teamNames.has(teamKey)) {
            return invalid(`${field} already contains team "${entry.name}". Each team name must be unique within a field.`);
          }

          teamNames.add(teamKey);

          for (const player of entry.players) {
            const playerKey = `${scope}|${player.toLowerCase()}`;

            if (people.has(playerKey)) {
              return invalid(`${field} already contains player "${player}". Each player can appear only once within a field.`);
            }

            people.add(playerKey);
          }
        }
      }

      // Home fields are validated against the field setup created alongside.
      // (Checked again engine-side; this catches typos early with a clear error.)
      if (Array.isArray(p.fieldNames)) {
        const createdFieldCount = p.fieldNames.length;

        for (const entry of parsed.value) {
          if (entry.fieldId && Number(entry.fieldId) > createdFieldCount) {
            return invalid(`Participant ${entry.name} is assigned to field ${entry.fieldId}, but only ${createdFieldCount} fields are created`);
          }
        }
      }

      const thirdPlaceMatch = p.thirdPlaceMatch === undefined ? true : asBool(p.thirdPlaceMatch);

      if (thirdPlaceMatch === null) return invalid('thirdPlaceMatch must be a boolean');
      const seeded = p.seeded === undefined ? true : asBool(p.seeded);

      if (seeded === null) return invalid('seeded must be a boolean');
      let seedValue: number | null = null;

      if (p.seedValue !== undefined && p.seedValue !== null && p.seedValue !== '') {
        seedValue = asInt(p.seedValue, 0, 2 ** 31);

        if (seedValue === null) return invalid('seedValue must be a non-negative integer');
      }

      const settings = isRecord(p.settings) ? p.settings : null;
      const generated = p.generateBracket === undefined ? true : asBool(p.generateBracket);

      if (generated === null) return invalid('generateBracket must be a boolean');
      let fieldNames: string[] | undefined;

      if (p.fieldNames !== undefined && p.fieldNames !== null) {
        if (!Array.isArray(p.fieldNames)) return invalid('fieldNames must be an array');

        if (p.fieldNames.length < MIN_FIELDS || p.fieldNames.length > MAX_FIELDS) {
          return invalid(`fieldNames must have ${MIN_FIELDS}..${MAX_FIELDS} entries`);
        }

        fieldNames = [];

        for (const entry of p.fieldNames) {
          const fieldName = asString(entry, 24);

          if (!fieldName) return invalid('Field names must be 1-24 characters');
          fieldNames.push(fieldName);
        }
      }

      let manualOrder: (number | null)[] | null = null;

      if (p.manualOrder !== undefined && p.manualOrder !== null) {
        if (!Array.isArray(p.manualOrder)) return invalid('manualOrder must be an array');

        if (p.manualOrder.length < 2 || p.manualOrder.length > 512) {
          return invalid('manualOrder must have 2..512 slots');
        }

        if ((p.manualOrder.length & (p.manualOrder.length - 1)) !== 0) {
          return invalid('manualOrder length must be a power of two (2, 4, 8, 16, ...)');
        }

        manualOrder = [];

        for (const entry of p.manualOrder) {
          if (entry === null) {
            manualOrder.push(null);
            continue;
          }

          const index = asInt(entry, 0, parsed.value.length - 1);

          if (index === null) return invalid('manualOrder entries must be participant indexes or null');
          manualOrder.push(index);
        }

        const used = manualOrder.filter((entry): entry is number => entry !== null);

        if (new Set(used).size !== used.length) {
          return invalid('Each participant can only occupy one bracket slot');
        }
      }

      const radball = parseRadballCreate(p.radball, parsed.value.length);

      if (!radball.ok) return radball;

      if (format === 'radball' && manualOrder) {
        return invalid('Manual bracket slots do not apply to Radball round-robin groups');
      }

      // The fixture list is checked against the roster *and* the field setup,
      // because a match pinned to field 4 of a two-field hall is a fixture the
      // engine would have to silently unpin.
      const createdFieldCount = Array.isArray(p.fieldNames) ? p.fieldNames.length : null;
      const manualMatches = parseManualMatches(p.manualMatches, parsed.value.length, createdFieldCount);

      if (!manualMatches.ok) return manualMatches;

      if (format !== 'manual-schedule' && manualMatches.value) {
        return invalid('A manual schedule only applies to the manual schedule format');
      }

      if (format === 'manual-schedule' && manualMatches.value === null) {
        return invalid('A manual schedule needs at least one match');
      }

      // The wizard sends this only for a manual schedule; a custom tournament
      // carries the same choice inside its authored structure.
      if (p.sideChange !== undefined && format !== 'manual-schedule') {
        return invalid('sideChange only applies to a manual schedule');
      }

      const sideChange = p.sideChange === undefined ? false : asBool(p.sideChange);

      if (sideChange === null) return invalid('sideChange must be a boolean');

      if (format === 'custom-tournament' && manualOrder) {
        return invalid('Manual bracket slots do not apply to a custom tournament -- author the rounds instead');
      }

      const custom = parseCustomTournament(p.custom, parsed.value.length, createdFieldCount);

      if (!custom.ok) return custom;

      if (format !== 'custom-tournament' && custom.value) {
        return invalid('Groups and authored rounds only apply to the custom tournament format');
      }

      if (format === 'custom-tournament' && custom.value === null) {
        return invalid('A custom tournament needs at least one group');
      }

      if (format === 'radball' && radball.value?.preset === 'radball-10-team') {
        // The group a team plays in is the field it was registered on, so the
        // roster *is* the split: Group A is the teams on field 1, Group B those
        // on field 2. Two equal groups of at least two are the rules; both are
        // checked again in the engine, where the groups exist.
        if (Array.isArray(p.fieldNames) && p.fieldNames.length < 2) {
          return invalid('The World Cup format needs two playing fields: Group A on field 1, Group B on field 2');
        }

        const onField = (fieldId: string) => parsed.value.filter((entry) => entry.fieldId === fieldId).length;
        const groupA = onField('1');
        const groupB = onField('2');
        const adrift = parsed.value.find((entry) => entry.fieldId !== '1' && entry.fieldId !== '2');

        if (adrift) {
          return invalid(
            `${adrift.name} has no group: the World Cup format plays one group per field, so a team must be registered on field 1 (Group A) or field 2 (Group B)`,
          );
        }

        if (groupA !== groupB) {
          return invalid(
            `The World Cup format needs the same number of teams in both groups: field 1 has ${groupA} and field 2 has ${groupB}`,
          );
        }

        if (groupA < 2) {
          return invalid(
            `Each group needs at least 2 teams for a final phase; ${parsed.value.length} teams give ${groupA} per group`,
          );
        }
      }

      const confirmReplace = p.confirmReplace === undefined ? false : asBool(p.confirmReplace);

      if (confirmReplace === null) return invalid('confirmReplace must be a boolean');
      let expectedTournamentId: string | null = null;

      if (p.expectedTournamentId !== undefined && p.expectedTournamentId !== null) {
        expectedTournamentId = asString(p.expectedTournamentId, 64);

        if (!expectedTournamentId) return invalid('expectedTournamentId must be a tournament id or null');
      }

      const created: CreateTournamentInput = {
        name,
        format,
        participants: parsed.value,
        thirdPlaceMatch,
        seeded,
        seedValue,
        settings,
        generateBracket: generated,
        confirmReplace,
        expectedTournamentId,
      };

      if (fieldNames) created.fieldNames = fieldNames;

      if (manualOrder) created.manualOrder = manualOrder;

      if (manualMatches.value) created.manualMatches = manualMatches.value;

      created.sideChange = sideChange;

      if (radball.value) created.radball = radball.value;

      if (custom.value) created.custom = custom.value;

      if (p.sourceSetup !== undefined && p.sourceSetup !== null) {
        if (!isRecord(p.sourceSetup)) return invalid('sourceSetup must be an object');
        created.sourceSetup = p.sourceSetup;
      }

      if (p.fieldIds !== undefined && p.fieldIds !== null) {
        if (!Array.isArray(p.fieldIds) || p.fieldIds.length < 1 || p.fieldIds.length > MAX_FIELDS) {
          return invalid(`fieldIds must list 1..${MAX_FIELDS} playing fields`);
        }

        const fields: FieldId[] = [];

        for (const raw of p.fieldIds) {
          const fieldId = asFieldId(raw);

          if (!fieldId || fields.includes(fieldId)) return invalid('fieldIds must be distinct playing fields ("1".."8")');
          fields.push(fieldId);
        }

        created.fieldIds = fields;
      }

      return valid(created);
    },
  },
  'team.add': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const parsed = parseLibraryTeamInput(obj(payload));

      if (!parsed.ok) return parsed;

      return valid({ ...parsed.value });
    },
  },
  'team.update': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const id = reqId(p, 'id');

      if (!id) return invalid('id is required');
      // Validate the whole squad, not just the changed keys, so a partial edit
      // can never leave the library with a half-filled team.
      const current = parseLibraryTeamInput(p.team);

      if (!current.ok) return current;

      return valid({ id, team: { ...current.value } });
    },
  },
  'team.remove': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const id = reqId(obj(payload), 'id');

      if (!id) return invalid('id is required');

      return valid({ id });
    },
  },
  'team.reorder': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!Array.isArray(p.ids)) return invalid('ids must be an array');

      if (p.ids.length > 512) return invalid('Too many ids (max 512)');
      const ids: string[] = [];

      for (const entry of p.ids) {
        const id = asString(entry, 64);

        if (!id) return invalid('Every id must be a non-empty string');
        ids.push(id);
      }

      if (new Set(ids).size !== ids.length) return invalid('Duplicate ids');

      return valid({ ids });
    },
  },
  'team.import': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const parsed = parseLibraryTeamList(p.teams, 512);

      if (!parsed.ok) return parsed;

      if (parsed.value.length === 0) return invalid('Paste at least one team before importing');
      const mode = p.mode === 'replace' ? 'replace' : 'append';

      return valid({ teams: parsed.value, mode });
    },
  },
  'setup.save': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      let id: string | null = null;

      if (p.id !== undefined && p.id !== null && p.id !== '') {
        id = asString(p.id, 64);

        if (!id || !isRecordKeySafe(id)) return invalid('id must be a saved-setup id');
      }

      let name: string | null = null;

      if (p.name !== undefined && p.name !== null) {
        name = asString(p.name, 80);

        if (!name) return invalid('name must be 1-80 characters');
      }

      // The setup itself is a wide, deeply-nested structure that only means
      // anything in the context of the wizard's own rules (a manual draw only
      // makes sense for a knockout, the 10-team split needs ten teams, ...).
      // So the envelope is checked here and the body is normalised and judged
      // once, in one place, by `sanitiseSavedTournamentSetup` on the server.
      if (!isRecord(p.setup)) return invalid('setup must be an object');

      let category: 'saved' | 'finished' | null = null;

      if (p.category === 'finished' || p.category === 'saved') category = p.category;
      else if (p.category !== undefined && p.category !== null) return invalid('category must be saved or finished');

      return valid({ id, name, setup: p.setup, category });
    },
  },
  /**
   * File the setup the current tournament was created from on the Finished
   * shelf. No payload: the tournament id, completion time and source setup all
   * come from server state, so a spectator or a stale tab cannot file anything.
   */
  'run.assignToField': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const fieldId = asFieldId(obj(payload).fieldId);

      return fieldId ? valid({ fieldId }) : invalid('fieldId must be a playing field ("1".."8")');
    },
  },
  'run.activateField': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const fieldId = asFieldId(obj(payload).fieldId);

      return fieldId ? valid({ fieldId }) : invalid('fieldId must be a playing field ("1".."8")');
    },
  },
  'run.clearField': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const fieldId = asFieldId(obj(payload).fieldId);

      return fieldId ? valid({ fieldId }) : invalid('fieldId must be a playing field ("1".."8")');
    },
  },
  'setup.finish': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const raw = obj(payload).fieldId;
      const fieldId = raw === undefined ? undefined : asFieldId(raw);

      if (raw !== undefined && !fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ fieldId });
    },
  },
  'setup.rename': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const id = reqId(p, 'id');

      if (!id) return invalid('id is required');
      const name = asString(p.name, 80);

      if (!name) return invalid('name must be 1-80 characters');

      return valid({ id, name });
    },
  },
  'setup.remove': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const id = reqId(obj(payload), 'id');

      if (!id) return invalid('id is required');

      return valid({ id });
    },
  },
  'setup.import': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!Array.isArray(p.entries)) return invalid('entries must be an array');

      // The shelf cap (MAX_SAVED_TOURNAMENTS on the server): a file holding
      // more can never file everything, so it is refused as a whole.
      if (p.entries.length === 0 || p.entries.length > 64) {
        return invalid('entries must hold 1-64 setups');
      }

      const entries: Array<{
        id: string | null;
        name: string;
        setup: JsonValue;
        createdAt: number | null;
        updatedAt: number | null;
      }> = [];

      for (const raw of p.entries) {
        if (!isRecord(raw)) return invalid('each entry must be an object');
        const name = asString(raw.name, 80);

        if (!name) return invalid('each entry needs a name of 1-80 characters');

        if (!isRecord(raw.setup)) return invalid('each entry needs a setup object');
        let id: string | null = null;

        if (raw.id !== undefined && raw.id !== null && raw.id !== '') {
          id = asString(raw.id, 64);

          // Import ADOPTS a free id, so it becomes a record key like any other.
          if (!id || !isRecordKeySafe(id)) return invalid('id must be a saved-setup id');
        }

        const stamp = (value: JsonValue | undefined): number | null =>
          isNumber(value) && Number.isFinite(value) ? value : null;

        entries.push({
          id,
          name,
          setup: raw.setup,
          createdAt: stamp(raw.createdAt),
          updatedAt: stamp(raw.updatedAt),
        });
      }

      // The setup body itself is a wide, deeply-nested structure that is
      // normalised and judged once, in one place, on the server -- the same
      // deal as `setup.save`.
      return valid({ entries });
    },
  },
  'setup.importFolder': {
    permission: 'admin',
    fieldScoped: false,
    // No payload: the server reads whatever portable setup files sit in its
    // own `<dataDir>/setups` folder -- the shelf mirror's files plus anything
    // the host copied in. The folder path is never taken from the client.
    validate: (payload) => {
      obj(payload);

      return valid({});
    },
  },
  'tournament.update': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const out: CommandPayload = {};

      if (p.name !== undefined) {
        const name = asString(p.name, 80);

        if (!name) return invalid('name must be 1-80 characters');
        out.name = name;
      }

      if (p.thirdPlaceMatch !== undefined) {
        const b = asBool(p.thirdPlaceMatch);

        if (b === null) return invalid('thirdPlaceMatch must be a boolean');
        out.thirdPlaceMatch = b;
      }

      if (Object.keys(out).length === 0) return invalid('No changes supplied');

      return valid(out);
    },
  },
  'tournament.reset': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const confirm = asString(p.confirm, 40);

      if (confirm !== 'RESET') return invalid('Type RESET to confirm');

      return valid({ confirm });
    },
  },
  'tournament.complete': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const raw = obj(payload).fieldId;
      const fieldId = raw === undefined ? undefined : asFieldId(raw);

      if (raw !== undefined && !fieldId) return invalid('fieldId must be a playing field ("1".."8")');

      return valid({ fieldId });
    },
  },
  'bracket.generate': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const seeded = p.seeded === undefined ? true : asBool(p.seeded);

      if (seeded === null) return invalid('seeded must be a boolean');
      const thirdPlaceMatch = p.thirdPlaceMatch === undefined ? true : asBool(p.thirdPlaceMatch);

      if (thirdPlaceMatch === null) return invalid('thirdPlaceMatch must be a boolean');
      let seedValue: number | null = null;

      if (p.seedValue !== undefined && p.seedValue !== null && p.seedValue !== '') {
        seedValue = asInt(p.seedValue, 0, 2 ** 31);

        if (seedValue === null) return invalid('seedValue must be a non-negative integer');
      }

      if (p.order !== undefined && p.order !== null && !Array.isArray(p.order)) {
        return invalid('order must be an array');
      }

      let order: (string | null)[] | null = null;

      if (Array.isArray(p.order)) {
        if (p.order.length > 512) return invalid('Too many bracket slots');

        for (const entry of p.order) {
          if (entry !== null && !isString(entry)) return invalid('order entries must be ids or null');
        }

        order = p.order.map((entry) => (isString(entry) ? entry : null));
      }

      return valid({ seeded, seedValue, thirdPlaceMatch, order });
    },
  },
  'bracket.setSlot': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');

      if (p.slot !== 'A' && p.slot !== 'B') return invalid('slot must be "A" or "B"');

      const participantId =
        p.participantId === null || p.participantId === undefined
          ? null
          : asString(p.participantId, 64);

      return valid({ matchId, slot: p.slot, participantId });
    },
  },
  'radball.shootoutRecord': {
    permission: 'operator',
    fieldScoped: true,
    validate: (payload) => {
      const p = obj(payload);
      const matchId = reqId(p, 'matchId');

      if (!matchId) return invalid('matchId is required');
      const side = asString(p.side, 1);

      if (side !== 'A' && side !== 'B') return invalid('side must be "A" or "B"');
      const hit = asBool(p.hit);

      if (hit === null) return invalid('hit must be a boolean');
      const shooter = asInt(p.shooter, 0, 1);

      if (shooter === null) return invalid('shooter must be 0 or 1 (first or second player)');

      return valid({ matchId, side, hit, shooter });
    },
  },
  'radball.shootoutReset': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const matchId = reqId(obj(payload), 'matchId');

      if (!matchId) return invalid('matchId is required');

      return valid({ matchId });
    },
  },
  'radball.decisionCreate': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const teamAId = asString(p.teamAId, 64);
      const teamBId = asString(p.teamBId, 64);

      if (!teamAId || !teamBId) return invalid('teamAId and teamBId are required');

      if (teamAId === teamBId) return invalid('A team cannot play a decision match against itself');
      const phaseId = p.phaseId === undefined ? undefined : asString(p.phaseId, 64);
      const groupId = p.groupId === undefined ? undefined : asString(p.groupId, 64);
      const reason = p.reason === undefined ? 'MANUAL' : asString(p.reason, 40);

      if (!reason) return invalid('reason must be a short label');

      return valid({ teamAId, teamBId, phaseId, groupId, reason });
    },
  },
  'radball.qualify': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const phaseId = p.phaseId === undefined ? undefined : asString(p.phaseId, 64);

      return valid({ phaseId });
    },
  },
  /**
   * Create the six final-phase matches of the 10-team format. Refused until all
   * twenty preliminary fixtures are decided -- the engine, not the client, is
   * what decides whether it is too early.
   */
  'radball.finalPhase': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const confirm = p.confirm === undefined ? true : asBool(p.confirm);

      if (confirm === null) return invalid('confirm must be a boolean');
      const order = parseFinalKeyOrder(p.order, RADBALL_FINAL_KEY_UNIVERSE.length);

      if (!order.ok) return order;

      return valid({ confirm, order: order.value ?? null });
    },
  },
  /**
   * Reorder the final-phase queue. Advice only: the dependency chain is fixed by
   * the rules, so no order can make the final startable before its semifinals.
   */
  'radball.finalOrder': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const order = parseFinalKeyOrder(obj(payload).order, RADBALL_FINAL_KEY_UNIVERSE.length);

      if (!order.ok) return order;

      if (!order.value) return invalid('order must list the final-phase matches');

      return valid({ order: order.value });
    },
  },
  'settings.update': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!isRecord(p.patch)) return invalid('patch must be an object');

      return valid({ patch: p.patch });
    },
  },
  /**
   * Switch what a display shows.
   *
   * Deliberately `operator` rather than `admin`: the person who can see that
   * the match has gone to half-time is the operator standing at the field, and
   * making them walk to the desk to press Pause is the friction this exists to
   * remove. Each playing field owns its display, so an operator switches their
   * own field's screen (the field scope is enforced in dispatch); the host can
   * switch any of them plus the combined display.
   */
  'display.setScreen': {
    permission: 'operator',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!isDisplayScreen(p.screen)) {
        // Derived from the catalogue, never spelled out: a hardcoded list goes
        // stale the moment a screen is added, and the refusal then names the
        // screen the host just tried as one that does not exist.
        return invalid(`screen must be one of ${DISPLAY_SCREENS.join(', ')}`);
      }

      const out: CommandPayload = {};
      out.screen = p.screen;

      // Which display to switch: a field id ('1'..'8') for that field's own
      // TV, `infos` for the information wall, or omitted/'both' for the
      // combined display. Anything else is a typo the host should hear about
      // rather than a screen that never moves.
      if (p.target === undefined || p.target === null || p.target === '' || p.target === 'both' || p.target === 'all' || p.target === 'combined') {
        // Global/combined: no target stored.
      } else if (p.target === INFOS_TARGET) {
        // The information wall has no match of its own, so the pause notice is
        // refused here rather than quietly drawn on it.
        if (!isInfoScreen(p.screen)) {
          return invalid(`the Infos wall can show ${INFO_SCREENS.join(', ')}`);
        }

        out.target = INFOS_TARGET;
      } else {
        if (!isFieldId(p.target)) {
          return invalid('target must be a playing field ("1".."8"), "infos" or "both"');
        }

        out.target = p.target;
      }

      // The message is optional: switching screens and editing the pause text
      // are two different presses, and a switch that forgot the text must not
      // wipe what the host typed.
      if (p.message !== undefined) {
        if (p.message === null || p.message === '') out.message = null;
        else {
          const message = asString(p.message, 160);

          if (!message) return invalid('message must be 160 characters or fewer');
          out.message = message;
        }
      }

      return valid(out);
    },
  },
  /**
   * Choose the look of the clock screen.
   *
   * Operator on purpose, like the screen switch beside it: the person at the
   * field knows what the hall can read, and a walk to the desk for a display
   * setting is friction with no safety gain. The style is hall-wide (both
   * fields' clock screens read it), but it changes nothing outside the room --
   * unlike publishing to the public site, which stays an admin decision.
   * Spectators are still refused.
   */
  'display.setClockStyle': {
    permission: 'operator',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!isClockStyle(p.style)) {
        return invalid(`style must be one of ${CLOCK_STYLES.join(', ')}`);
      }

      return valid({ style: p.style });
    },
  },
  /**
   * Choose what the public spectator site's Display page shows.
   *
   * Deliberately separate from `display.setScreen`: the hall's projectors and
   * the public mirror have different audiences. Changing one must never move
   * the other, so this is its own command -- and an admin one, since a field
   * operator has no business publishing to the venue's public page.
   */
  'display.setPublicScreen': {
    permission: 'admin',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);

      if (!isPublicDisplayScreen(p.screen)) {
        return invalid(`screen must be one of ${PUBLIC_DISPLAY_SCREENS.join(', ')}`);
      }

      return valid({ screen: p.screen });
    },
  },
  'system.backup': {
    permission: 'admin',
    fieldScoped: false,
    validate: () => valid({}),
  },
  'system.demo': {
    permission: 'admin',
    fieldScoped: false,
    validate: () => valid({}),
  },
  'system.backupNow': {
    permission: 'admin',
    fieldScoped: false,
    validate: () => valid({}),
  },
  'device.identify': {
    permission: 'none',
    fieldScoped: false,
    validate: (payload) => {
      const p = obj(payload);
      const label = p.label === undefined ? undefined : asString(p.label, 40);
      const kind = p.kind === undefined ? undefined : asString(p.kind, 24);

      // `asString` returns null (not just undefined) for a missing or blank
      // value, so both have to be treated as "not supplied".
      if (kind !== undefined && kind !== null && !['operator', 'display', 'admin', 'spectator'].includes(kind)) {
        return invalid('kind is invalid');
      }

      return valid({ label, kind });
    },
  },
  'client.ping': {
    permission: 'none',
    fieldScoped: false,
    validate: () => valid({}),
  },
} satisfies Record<string, CommandSpec>;

export type CommandName = keyof typeof COMMANDS;

export function isCommandName(value: string): value is CommandName {
  return Object.prototype.hasOwnProperty.call(COMMANDS, value);
}
