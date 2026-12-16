/**
 * The saved-tournament library: whole tournament setups the host filed so the
 * same event can be run again without retyping it.
 *
 * It is deliberately modelled on the team library (`teams.ts`) and obeys the
 * same rules: pure functions over `TournamentState` that record a `Mutation`,
 * so it travels in the same snapshot and reaches every connected screen as the
 * same delta. Like the team library it survives `tournament.create` -- that is
 * the whole point of keeping it.
 *
 * A saved setup holds the *wizard's* values, not a ready-made create payload.
 * Loading one fills the wizard, where the host reviews it and can change
 * anything before a single fixture exists.
 */
import {
  MAX_FIELDS,
  MAX_MANUAL_MATCHES,
  MIN_FIELDS,
  isDrawMode,
  isRadballAgeCategory,
  isRadballFinalMode,
  isRadballSetupMode,
  isTournamentFormat,
  emptySavedTournamentLibrary,
  emptySavedTournamentSetup,
  type SavedManualMatch,
  type SavedTournamentCategory,
  type SavedTournamentEntry,
  type SavedTournamentLibrary,
  type SavedTournamentSetup,
  type StandingStatus,
  type TournamentState,
} from '../../shared/types';
import {
  computeResults,
  type FinalPlace,
  type GroupStatRow,
  type GroupStats,
  type ParticipantStats,
  type TournamentResults,
} from '../../shared/stats';
import { EngineError } from '../util/errors';
import { isRecordKeySafe } from '../../shared/protocol';
import { isBoolean, isFieldId, isNumber, isRecord, isString } from '../../shared/types';
import type {
  JsonValue,
  SavedCustomGroup,
  SavedCustomGroupGame,
  SavedCustomRound,
} from '../../shared/types';
import type { Ctx, Mutation } from './state';
import { pushEvent } from './state';

/**
 * A club runs a handful of distinct events; a host who files one per team per
 * season is already misusing the shelf. The cap only exists so a runaway
 * client cannot grow the snapshot without bound.
 */
export const MAX_SAVED_TOURNAMENTS = 64;

const MAX_LABEL = 80;

const MAX_NAME = 24;

const MAX_ROSTER_ROWS = 512;

const MAX_MANUAL_SLOTS = 512;

const MAX_INCREMENTS = 6;

const MIN_DURATION_SEC = 10;

const MAX_DURATION_SEC = 120 * 60;

/** A round label is what the match itself shows, so it is the same 24 as a field name. */
const MAX_ROUND_NAME = 24;

/** One field's roster text is bounded too, so one paste cannot fill the disk. */
const MAX_ROSTER_CHARS = 40_000;

export interface SaveTournamentSetupInput {
  /** Present when overwriting an existing shelf entry; absent means "file it new". */
  id?: string | null;
  /** The shelf label. Falls back to the tournament name when blank. */
  name?: string | null;
  setup: SavedTournamentSetup;
  /** Which shelf to file it on. Absent means the ordinary saved shelf. */
  category?: SavedTournamentCategory | null;
  /** Identity of the event an auto-filed finished entry belongs to. */
  finishedTournamentId?: string | null;
  finishedAt?: number | null;
  /** Statistics captured for a finished event. */
  results?: TournamentResults | null;
}

/**
 * Library records are plain objects, so a lookup of `entries["__proto__"]`
 * resolves through the prototype chain and comes back truthy -- an id from a
 * hand-edited file (the wire validators refuse it) could otherwise pass every
 * existence check and then be *written* through the same resolution. Every
 * lookup that decides existence asks for an own property.
 */
function ownEntry(library: SavedTournamentLibrary, id: string): SavedTournamentEntry | undefined {
  if (!Object.prototype.hasOwnProperty.call(library.entries, id)) return undefined;

  return library.entries[id];
}

function bool(value: JsonValue | undefined, fallback: boolean): boolean {
  return isBoolean(value) ? value : fallback;
}

function int(value: JsonValue | undefined, fallback: number, min: number, max: number): number {
  return isNumber(value) && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/**
 * Per-field roster text, taken verbatim.
 *
 * Nothing is trimmed or shortened here: a roster the host typed is the roster
 * they get back, and silently dropping the tail of one would lose teams without
 * a word. Oversized input is refused by `assertUsable` instead, with a reason.
 */
function rosterText(value: JsonValue | undefined, fieldCount: number): string[] {
  const source = Array.isArray(value) ? value : [];
  const out: string[] = [];

  for (let index = 0; index < fieldCount; index += 1) {
    const raw = source[index];
    out.push(isString(raw) ? raw : '');
  }

  return out;
}

function manualSlots(value: JsonValue | undefined): (string | null)[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, MAX_MANUAL_SLOTS)
    .map((entry) => (isString(entry) && entry.length > 0 ? entry.slice(0, 200) : null));
}

/**
 * The fixtures of a saved manual schedule.
 *
 * Every side is kept as the participant *key* it arrived as and is validated
 * against nothing: a saved setup is data the host may have hand-edited, and the
 * wizard -- which knows the roster -- is where a key that no longer matches
 * anybody gets reported. Truncating a round label rather than dropping the
 * fixture keeps the schedule readable; a field index outside the setup's own
 * fields becomes null, because pinning a fixture to a field that does not exist
 * is exactly the kind of silent surprise the shelf should not carry.
 */
function manualMatches(value: JsonValue | undefined, fieldCount: number): SavedManualMatch[] {
  if (!Array.isArray(value)) return [];
  const out: SavedManualMatch[] = [];

  for (const raw of value.slice(0, MAX_MANUAL_MATCHES)) {
    if (!isRecord(raw)) continue;

    const side = (entry: JsonValue | undefined): string | null =>
      isString(entry) && entry.length > 0 ? entry.slice(0, 200) : null;

    const round = isString(raw.round) ? raw.round.trim().slice(0, MAX_ROUND_NAME) : '';

    const fieldIndex =
      isNumber(raw.fieldIndex) && Number.isInteger(raw.fieldIndex) && raw.fieldIndex >= 0 && raw.fieldIndex < fieldCount
        ? raw.fieldIndex
        : null;

    out.push({ a: side(raw.a), b: side(raw.b), round, fieldIndex });
  }

  return out;
}

/**
 * The scoring buttons as numbers, or the documented default when the stored list
 * is unusable. The rule is deliberately the wizard's own: one malformed button
 * throws the whole list away rather than quietly leaving the host with a
 * half-populated bracket and no warning.
 */
function scoringIncrements(value: JsonValue | undefined): number[] {
  const fallback = [1, 2, 3];

  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_INCREMENTS) return fallback;
  const out: number[] = [];

  for (const entry of value) {
    if (!isNumber(entry) || !Number.isInteger(entry) || entry === 0 || Math.abs(entry) > 99) {
      return fallback;
    }

    if (out.includes(entry)) return fallback;
    out.push(entry);
  }

  return out;
}

/**
 * Turn anything into a usable setup: every field clamped, nothing dropped
 * silently except a genuinely malformed row, and the field roster trimmed to
 * the fields the setup actually has.
 */
export function sanitiseSavedTournamentSetup(
  input: JsonValue | SavedTournamentSetup | undefined,
): SavedTournamentSetup {
  const base = emptySavedTournamentSetup();

  if (!isRecord(input)) return base;

  const names = Array.isArray(input.fieldNames)
    ? input.fieldNames
        .filter((entry): entry is string => isString(entry))
        .map((entry) => entry.trim().slice(0, MAX_NAME))
        .filter(Boolean)
        .slice(0, MAX_FIELDS)
    : [];

  const fieldNames = names.length > 0 ? names : base.fieldNames;
  const age = isRadballAgeCategory(input.ageCategory) ? input.ageCategory : base.ageCategory;
  const setupMode = isRadballSetupMode(input.setupMode) ? input.setupMode : base.setupMode;
  const finalMode = isRadballFinalMode(input.finalMode) ? input.finalMode : base.finalMode;

  const seedValue = isString(input.seedValue) ? input.seedValue.trim().slice(0, 20) : base.seedValue;

  const sanitised: SavedTournamentSetup = {
    version: 1,
    name: isString(input.name) ? input.name.trim().slice(0, MAX_LABEL) : '',
    format: isTournamentFormat(input.format) ? input.format : base.format,
    fieldNames,
    fieldBulk: rosterText(input.fieldBulk, fieldNames.length),
    radballBulk: rosterText(input.radballBulk, fieldNames.length),
    thirdPlace: bool(input.thirdPlace, base.thirdPlace),
    seeded: bool(input.seeded, base.seeded),
    seedValue,
    drawMode: isDrawMode(input.drawMode) ? input.drawMode : base.drawMode,
    manualSlots: manualSlots(input.manualSlots),
    manualMatches: manualMatches(input.manualMatches, fieldNames.length),
    durationSec: int(input.durationSec, base.durationSec, MIN_DURATION_SEC, MAX_DURATION_SEC),
    scoringIncrements: scoringIncrements(input.scoringIncrements),
    autoLoadNext: bool(input.autoLoadNext, base.autoLoadNext),
    autoAssignNext: bool(input.autoAssignNext, base.autoAssignNext),
    ageCategory: age,
    reducedTime: bool(input.reducedTime, base.reducedTime),
    minRestMinutes: int(input.minRestMinutes, base.minRestMinutes, 0, 240),
    setupMode,
    groupCount: int(input.groupCount, base.groupCount, 1, 4),
    doubleLeg: bool(input.doubleLeg, base.doubleLeg),
    finalMode,
    bdrPreset: bool(input.bdrPreset, base.bdrPreset),
  };

  // The custom-tournament parts are optional by design: a setup filed before
  // the format existed carries none of them, and normalisation must stay
  // identity for it -- the shelf test pins that.
  if (input.customGroups !== undefined) sanitised.customGroups = customGroups(input.customGroups);

  if (input.customGroupGames !== undefined) sanitised.customGroupGames = customGroupGames(input.customGroupGames);

  if (input.customRounds !== undefined) sanitised.customRounds = customRounds(input.customRounds);

  // Optional like the custom structure: a shelf written before change-of-ends
  // existed must stay byte-for-byte itself, but a setup that recorded the
  // choice has to give it back when it is loaded.
  if (input.sideChange !== undefined) sanitised.sideChange = bool(input.sideChange, false);

  // Same for the field count: an older shelf means "all of its fields", but a
  // newer one must not silently grow to the host's whole hall on load.
  if (input.fieldCount !== undefined) {
    sanitised.fieldCount = int(input.fieldCount, fieldNames.length, MIN_FIELDS, fieldNames.length);
  }

  return sanitised;
}

/* ------------------------------------------------------------------ */
/* Custom-tournament setup parts                                       */
/* ------------------------------------------------------------------ */

const MAX_CUSTOM_SAVED_GROUPS = 8;

const MAX_CUSTOM_SAVED_ROUNDS = 64;

/** Group roster text is bounded like a field's roster: same limits, same reason. */
function customGroups(input: JsonValue | undefined): SavedCustomGroup[] {
  if (!Array.isArray(input)) return [];

  return input.slice(0, MAX_CUSTOM_SAVED_GROUPS).flatMap((raw) => {
    if (!isRecord(raw) || !isString(raw.name)) return [];

    return [
      {
        name: raw.name.trim().slice(0, 24),
        // Stored as typed, like every roster on the shelf.
        csv: isString(raw.csv) ? raw.csv.slice(0, MAX_ROSTER_CHARS) : '',
        fieldId: isString(raw.fieldId) && isFieldId(raw.fieldId) ? raw.fieldId : null,
      },
    ];
  });
}

function customGroupGames(input: JsonValue | undefined): SavedCustomGroupGame[] {
  if (!Array.isArray(input)) return [];

  return input.slice(0, MAX_MANUAL_MATCHES).flatMap((raw) => {
    if (!isRecord(raw)) return [];

    return [
      {
        a: isString(raw.a) ? raw.a : null,
        b: isString(raw.b) ? raw.b : null,
      },
    ];
  });
}

function customRounds(input: JsonValue | undefined): SavedCustomRound[] {
  if (!Array.isArray(input)) return [];

  return input.slice(0, MAX_CUSTOM_SAVED_ROUNDS).flatMap((raw) => {
    if (!isRecord(raw) || !isString(raw.name) || !Array.isArray(raw.games)) return [];

    return [
      {
        name: raw.name.trim().slice(0, 24),
        games: raw.games.slice(0, MAX_MANUAL_MATCHES).flatMap((game) => {
          if (!isRecord(game)) return [];

          return [
            {
              a: isString(game.a) ? game.a : '',
              b: isString(game.b) ? game.b : '',
              // `isNumber` is the sanctioned boundary parser; a corrupted
              // place reads as "not a placement game" rather than as a crash.
              winnerPlace: isNumber(game.winnerPlace) ? game.winnerPlace : null,
              loserPlace: isNumber(game.loserPlace) ? game.loserPlace : null,
            },
          ];
        }),
      },
    ];
  });
}

/**
 * The wizard text that actually carries this format's roster. A custom
 * tournament never fills fieldBulk: its teams are authored one CSV text per
 * group, and both the save and the load path have to look there.
 */
function rosterTexts(setup: SavedTournamentSetup): string[] {
  if (setup.format === 'custom-tournament') return (setup.customGroups ?? []).map((group) => group.csv);

  return setup.format === 'radball' ? setup.radballBulk : setup.fieldBulk;
}

/** Roster rows in wizard roster text: blank blocks hold nobody. */
function rosterRows(texts: string[]): number {
  return texts.reduce((sum, text) => sum + (text.trim() ? text.split(/\r?\n/).length : 0), 0);
}

/**
 * A setup that would produce nothing the host could create is refused at save
 * time, not at load time: the wizard can only file a setup it already
 * considers valid, so a malformed entry on the shelf would only ever be the
 * result of a hand-edited file.
 */
function assertUsable(entry: { name: string; setup: SavedTournamentSetup }): void {
  if (!entry.name) throw new EngineError('BAD_REQUEST', 'Give this setup a name so you can find it again.');

  if (entry.name.length > MAX_LABEL) {
    throw new EngineError('BAD_REQUEST', `The name must be ${MAX_LABEL} characters or fewer.`);
  }

  const { setup } = entry;

  if (!setup.name) throw new EngineError('BAD_REQUEST', 'The setup needs a tournament name.');

  if (setup.fieldNames.length < 1) {
    throw new EngineError('BAD_REQUEST', 'A setup needs at least one playing field.');
  }

  const custom = setup.format === 'custom-tournament';
  const roster = rosterTexts(setup);
  const rows = rosterRows(roster);

  if (setup.format === 'radball' ? rows < 3 : rows < 2) {
    throw new EngineError(
      'BAD_REQUEST',
      setup.format === 'radball'
        ? 'A Radball setup needs at least 3 teams.'
        : 'A setup needs at least 2 participants.',
    );
  }

  if (rows > MAX_ROSTER_ROWS) {
    throw new EngineError('BAD_REQUEST', `A setup holds at most ${MAX_ROSTER_ROWS} roster rows.`);
  }

  // A manual schedule with no fixture in it cannot create a tournament: the
  // engine has nothing to put on the board and nothing the host could fix on the
  // review step. Refused here, where the wizard is still open and the roster is
  // still in front of them.
  if (setup.format === 'manual-schedule') {
    const usable = setup.manualMatches.filter((entry) => entry.a && entry.b).length;

    if (usable === 0) {
      throw new EngineError(
        'BAD_REQUEST',
        'A manual schedule needs at least one match: pick the two teams that play each other.',
      );
    }
  }

  for (const text of roster) {
    if (text.length > MAX_ROSTER_CHARS) {
      throw new EngineError(
        'BAD_REQUEST',
        `One ${custom ? "group's" : "field's"} roster is too long to save (max ${MAX_ROSTER_CHARS} characters).`,
      );
    }
  }

  // The World Cup preset plays one group per field, so the shelf refuses exactly
  // what the wizard refuses: a team on a third field, or two field rosters that
  // are not the two equal groups of at least two the final phase pairs A-rank
  // against B-rank. A saved setup must be loadable.
  if (setup.format === 'radball' && setup.setupMode === 'ten-team') {
    if (setup.fieldNames.length < 2) {
      throw new EngineError(
        'BAD_REQUEST',
        'The World Cup format needs two playing fields: Group A on field 1, Group B on field 2.',
      );
    }

    const counts = setup.radballBulk.map((text) => text.split(/\r?\n/).filter((line) => line.trim()).length);
    const groupA = counts[0] ?? 0;
    const groupB = counts[1] ?? 0;
    const [fieldA = 'field 1', fieldB = 'field 2'] = setup.fieldNames;

    if (counts.slice(2).some((count) => count > 0)) {
      throw new EngineError(
        'BAD_REQUEST',
        `The World Cup format plays one group per field: put every team on ${fieldA} or ${fieldB}.`,
      );
    }

    if (groupA !== groupB) {
      throw new EngineError(
        'BAD_REQUEST',
        `The World Cup format needs the same number of teams in both groups: ${fieldA} has ${groupA} and ${fieldB} has ${groupB}.`,
      );
    }
    // No separate check for a group of one: the three-row roster floor above and
    // this equal-size rule together leave 2/2 as the smallest legal setup.
  }
}

function markDirty(mut: Mutation): void {
  mut.savedTournaments = true;
  mut.urgency = 'immediate';
}

/**
 * File a setup on the shelf, or overwrite the one named by `id`.
 *
 * Overwriting keeps the entry's identity and `createdAt`, so a shelf label the
 * host already knows does not turn into a different card. The label is only
 * unique among *other* entries: re-saving "City Open 2026" onto itself has to
 * work, or a setup could never be corrected in place.
 */
export function saveTournamentSetup(
  state: TournamentState,
  input: SaveTournamentSetupInput,
  ctx: Ctx,
  mut: Mutation,
): SavedTournamentEntry {
  const library = state.savedTournaments;
  const setup = sanitiseSavedTournamentSetup(input.setup);
  const existing = input.id ? ownEntry(library, input.id) : undefined;

  if (input.id && !existing) {
    throw new EngineError('NOT_FOUND', 'That saved setup is no longer on the shelf.');
  }

  const fallbackLabel = setup.name;
  const name = (input.name ?? '').trim() || (existing?.name ?? fallbackLabel);

  const clash = Object.values(library.entries).find(
    (entry) => entry.id !== existing?.id && entry.name.toLowerCase() === name.toLowerCase(),
  );

  if (clash) {
    throw new EngineError('CONFLICT', `The shelf already holds a setup called "${clash.name}".`);
  }

  if (!existing && library.order.length >= MAX_SAVED_TOURNAMENTS) {
    throw new EngineError('BAD_REQUEST', `The shelf holds at most ${MAX_SAVED_TOURNAMENTS} saved setups.`);
  }

  const category: SavedTournamentCategory = input.category === 'finished' ? 'finished' : 'saved';

  const entry: SavedTournamentEntry = existing
    ? { ...existing, name, setup, updatedAt: ctx.now }
    : {
        id: ctx.newId('s'),
        name,
        setup,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };

  // Only write the optional category fields when they carry information, so an
  // ordinary save keeps the exact shape older shelves already have on disk.
  if (input.category || category === 'finished') entry.category = category;

  if (input.finishedTournamentId !== undefined && input.finishedTournamentId !== null) {
    entry.finishedTournamentId = input.finishedTournamentId;
  }

  if (input.finishedAt !== undefined && input.finishedAt !== null) entry.finishedAt = input.finishedAt;

  if (input.results) entry.results = input.results;

  assertUsable(entry);
  library.entries[entry.id] = entry;

  if (!existing) library.order.push(entry.id);
  markDirty(mut);
  pushEvent(
    mut,
    existing ? 'SETUP_UPDATED' : 'SETUP_SAVED',
    { key: existing ? 'event.setupUpdated' : 'event.setupSaved', params: { name: entry.name } },
    { data: { setupId: entry.id } },
  );

  return entry;
}

/**
 * File the setup a completed tournament was created from on the Finished shelf.
 *
 * Called once by the host when it sees the event reach COMPLETED. The source
 * setup travels in the state from creation time, so a browser reload or a
 * different device filing it makes no difference. A repeat call is a no-op:
 * the entry carries the tournament id, so the same event can never be filed
 * twice even if two tabs notice the completion at once.
 */
/**
 * The change-of-ends choice the event was actually played with.
 *
 * `sourceSetup` is a snapshot from creation time: it can predate the option, or
 * come from a one-click shelf load whose draft had not caught up. The live event
 * is the authority for what happened on the field, so the Finished shelf takes
 * the choice from here. Custom tournaments keep it on their matches rather than
 * on the tournament, hence both reads.
 */
function sideChangeOfTournament(state: TournamentState): boolean {
  if (state.tournament?.sideChange === true) return true;

  return Object.values(state.matches).some(
    (match) => match.sideChange === true || match.custom?.sideChange === true,
  );
}

export function fileFinishedTournament(
  state: TournamentState,
  ctx: Ctx,
  mut: Mutation,
): SavedTournamentEntry {
  const tournament = state.tournament;

  if (!tournament || tournament.status !== 'COMPLETED') {
    throw new EngineError('BAD_REQUEST', 'Only a completed tournament can be filed as finished.');
  }

  if (!state.sourceSetup) {
    throw new EngineError('BAD_REQUEST', 'This tournament has no setup to file on the finished shelf.');
  }

  const already = Object.values(state.savedTournaments.entries).find(
    (entry) => entry.finishedTournamentId === tournament.id,
  );

  const completedAt = tournament.completedAt ?? ctx.now;

  // Entries filed before statistics were archived have no numbers. Fill them on
  // the next filing pass while the event is still loaded, so the Finished card
  // becomes useful without the host deleting and re-filing it.
  if (already) {
    if (!already.results) {
      already.results = { ...computeResults(state), generatedAt: completedAt };
      markDirty(mut);
    }

    return already;
  }


  const day = new Date(completedAt).toISOString().slice(0, 10);
  const base = `${tournament.name || 'Tournament'} · ${day}`;
  let label = base;
  let suffix = 2;

  while (
    Object.values(state.savedTournaments.entries).some(
      (entry) => entry.name.toLowerCase() === label.toLowerCase(),
    )
  ) {
    label = `${base} (${suffix})`;
    suffix += 1;
  }

  // Keep the final statistics with the entry: once this event is replaced by a
  // new one its matches are gone, and a Finished card with no numbers cannot
  // answer "who won?" months later.
  const results = { ...computeResults(state), generatedAt: completedAt };

  return saveTournamentSetup(
    state,
    {
      name: label.slice(0, MAX_LABEL),
      setup: { ...state.sourceSetup, sideChange: sideChangeOfTournament(state) },
      category: 'finished',
      finishedTournamentId: tournament.id,
      finishedAt: completedAt,
      results,
    },
    ctx,
    mut,
  );
}

/** Rename a shelf entry without touching the setup it points at. */
export function renameTournamentSetup(
  state: TournamentState,
  id: string,
  rawName: string,
  ctx: Ctx,
  mut: Mutation,
): SavedTournamentEntry {
  const library = state.savedTournaments;
  const entry = ownEntry(library, id);

  if (!entry) throw new EngineError('NOT_FOUND', 'That saved setup is no longer on the shelf.');
  const name = rawName.trim();
  assertUsable({ name, setup: entry.setup });

  const clash = Object.values(library.entries).find(
    (other) => other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
  );

  if (clash) {
    throw new EngineError('CONFLICT', `The shelf already holds a setup called "${clash.name}".`);
  }

  entry.name = name;
  entry.updatedAt = ctx.now;
  markDirty(mut);
  pushEvent(mut, 'SETUP_UPDATED', { key: 'event.setupRenamed', params: { name } }, {
    data: { setupId: id },
  });

  return entry;
}

export function removeTournamentSetup(
  state: TournamentState,
  id: string,
  mut: Mutation,
): SavedTournamentEntry {
  const library = state.savedTournaments;
  const entry = ownEntry(library, id);

  if (!entry) throw new EngineError('NOT_FOUND', 'That saved setup is no longer on the shelf.');
  delete library.entries[id];
  library.order = library.order.filter((entryId) => entryId !== id);
  markDirty(mut);
  pushEvent(mut, 'SETUP_REMOVED', { key: 'event.setupRemoved', params: { name: entry.name } }, {
    data: { setupId: id },
  });

  return entry;
}

/** One shelf entry as it arrives from an exported shelf file (`setup.import`). */
export interface ImportSetupEntry {
  /** Kept when free so exporting and re-importing is a no-op on the same shelf. */
  id?: string | null;
  name: string;
  /** Judged only by `sanitiseSavedTournamentSetup`, as everywhere else. */
  setup: JsonValue;
  createdAt?: number | null;
  updatedAt?: number | null;
}

/** How a bulk import went: entries filed on the shelf and rows skipped. */
export type ImportSetupsOutcome = {
  added: number;
  skipped: number;
};

/**
 * Bulk-file entries from another installation's shelf.
 *
 * The rules follow `importLibraryTeams`: rows that cannot be made usable are
 * skipped rather than failing the whole file, and the shelf stops at its cap.
 * An entry whose id already exists is only re-counted as new when its content
 * differs -- exporting a shelf and importing it back onto the same host must
 * not duplicate it, while the same file on a second host files everything.
 */
export function importTournamentSetups(
  state: TournamentState,
  inputs: ImportSetupEntry[],
  ctx: Ctx,
  mut: Mutation,
): ImportSetupsOutcome {
  const library = state.savedTournaments;
  const claimed = new Set(Object.values(library.entries).map((entry) => entry.name.toLowerCase()));
  const taken = (name: string): boolean => claimed.has(name.toLowerCase());

  const claim = (name: string): string => {
    claimed.add(name.toLowerCase());

    return name;
  };

  const uniqueName = (name: string): string => {
    if (!taken(name)) return claim(name);
    let n = 2;

    while (taken(`${name} (${n})`)) n += 1;

    return claim(`${name} (${n})`);
  };

  const stamp = (value: number | null | undefined): number =>
    isNumber(value) && Number.isFinite(value) ? value : ctx.now;

  let added = 0;
  let skipped = 0;

  for (const raw of inputs) {
    if (library.order.length >= MAX_SAVED_TOURNAMENTS) {
      skipped += 1;
      continue;
    }

    const setup = sanitiseSavedTournamentSetup(raw.setup);
    const name = (raw.name ?? '').trim().slice(0, MAX_LABEL) || setup.name.trim().slice(0, MAX_LABEL);
    // An incoming id is ADOPTED when it is free, so it becomes a record key:
    // an unsafe one (only possible from a hand-edited file -- the command
    // validator refuses it) is ignored and the entry files under a fresh id.
    const adoptId = raw.id && isRecordKeySafe(raw.id) ? raw.id : null;
    const existing = adoptId ? ownEntry(library, adoptId) : undefined;

    if (
      existing &&
      existing.name === name &&
      JSON.stringify(existing.setup) === JSON.stringify(setup)
    ) {
      skipped += 1;
      continue;
    }

    try {
      assertUsable({ name, setup });
    } catch {
      skipped += 1;
      continue;
    }

    const entry: SavedTournamentEntry = {
      // A known id with different content gets a fresh identity, so importing
      // never overwrites a shelf entry the host already has.
      id: existing ? ctx.newId('s') : (adoptId ?? ctx.newId('s')),
      name: uniqueName(name),
      setup,
      createdAt: stamp(raw.createdAt),
      updatedAt:
        isNumber(raw.updatedAt) && Number.isFinite(raw.updatedAt) ? raw.updatedAt : stamp(raw.createdAt),
    };

    library.entries[entry.id] = entry;
    library.order.push(entry.id);
    added += 1;
  }

  if (added > 0) {
    markDirty(mut);

    // Four shapes, the same reason `importLibraryTeams` splits one/many: the
    // singular needs its own sentence in both languages.
    const key =
      added === 1
        ? skipped > 0
          ? 'event.setupsImportedOneSkipped'
          : 'event.setupsImportedOne'
        : skipped > 0
          ? 'event.setupsImportedSkipped'
          : 'event.setupsImported';

    pushEvent(mut, 'SETUPS_IMPORTED', { key, params: { n: added, skipped } });
  }

  return { added, skipped };
}

/**
 * Defensive normalisation of a shelf read from disk or a backup file. Entries
 * that cannot be made sense of are dropped rather than refusing to start, so a
 * hand-edited file can never take the whole scoreboard down with it.
 */
function parseStandingStatus(raw: JsonValue | undefined): StandingStatus {
  if (raw === 'qualified' || raw === 'playoff' || raw === 'tied' || raw === 'eliminated') return raw;

  return 'open';
}

/** Rebuild the statistics archived with a finished event from an untrusted file. */
function sanitiseArchivedResults(value: JsonValue | undefined): TournamentResults | null {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null;

  const num = (raw: JsonValue | undefined): number => (isNumber(raw) ? raw : 0);
  const rows: ParticipantStats[] = [];

  for (const raw of value.rows) {
    if (!isRecord(raw)) continue;
    const participantId = isString(raw.participantId) ? raw.participantId : '';
    const name = isString(raw.name) ? raw.name : '';

    if (!participantId || !name) continue;

    rows.push({
      participantId,
      name,
      team: isString(raw.team) ? raw.team : null,
      seed: isNumber(raw.seed) ? raw.seed : null,
      played: num(raw.played),
      wins: num(raw.wins),
      losses: num(raw.losses),
      draws: num(raw.draws),
      pointsFor: num(raw.pointsFor),
      pointsAgainst: num(raw.pointsAgainst),
      pointDifference: num(raw.pointDifference),
      winRate: num(raw.winRate),
      eliminatedInRound: isNumber(raw.eliminatedInRound) ? raw.eliminatedInRound : null,
      eliminatedInRoundName: isString(raw.eliminatedInRoundName) ? raw.eliminatedInRoundName : null,
      place: isNumber(raw.place) ? raw.place : null,
    });
  }

  // Custom tournaments carry their placement-game ranking alongside the
  // statistics. Keep only well-formed entries: a hand-edited shelf must not be
  // able to put a nonsense place on the Finished card.
  const finalPlaces: FinalPlace[] | undefined = Array.isArray(value.finalPlaces)
    ? value.finalPlaces.flatMap((raw) => {
        if (!isRecord(raw)) return [];
        const participantId = isString(raw.participantId) ? raw.participantId : '';
        const place = isNumber(raw.place) ? raw.place : 0;

        if (!participantId || !Number.isInteger(place) || place < 1) return [];

        return [{ place, participantId, name: isString(raw.name) ? raw.name : '' }];
      })
    : undefined;

  // Group tables archived with the event. Older entries have none, and a
  // hand-edited row that cannot be read is dropped instead of shown.
  const groups: GroupStats[] | undefined = Array.isArray(value.groups)
    ? value.groups.flatMap((raw) => {
        if (!isRecord(raw) || !Array.isArray(raw.rows)) return [];
        const groupId = isString(raw.groupId) ? raw.groupId : '';
        const groupName = isString(raw.groupName) ? raw.groupName : '';

        if (!groupId || !groupName) return [];
        const rows: GroupStatRow[] = [];

        for (const rawRow of raw.rows) {
          if (!isRecord(rawRow)) continue;
          const teamId = isString(rawRow.teamId) ? rawRow.teamId : '';
          const name = isString(rawRow.name) ? rawRow.name : '';

          if (!teamId || !name) continue;

          rows.push({
            teamId,
            name,
            played: num(rawRow.played),
            won: num(rawRow.won),
            drawn: num(rawRow.drawn),
            lost: num(rawRow.lost),
            goalsFor: num(rawRow.goalsFor),
            goalsAgainst: num(rawRow.goalsAgainst),
            goalDiff: num(rawRow.goalDiff),
            points: num(rawRow.points),
            rank: num(rawRow.rank),
            status: parseStandingStatus(rawRow.status),
            note: isString(rawRow.note) ? rawRow.note : null,
          });
        }

        if (rows.length === 0) return [];

        return [
          {
            groupId,
            groupName,
            phaseName: isString(raw.phaseName) ? raw.phaseName : null,
            rows,
          },
        ];
      })
    : undefined;

  const results: TournamentResults = {
    tournamentName: isString(value.tournamentName) ? value.tournamentName : '',
    status: isString(value.status) ? value.status : 'COMPLETED',
    champion: null,
    runnerUp: null,
    thirdPlace: null,
    finishedMatches: num(value.finishedMatches),
    totalMatches: num(value.totalMatches),
    totalPoints: num(value.totalPoints),
    rows,
    generatedAt: num(value.generatedAt),
  };

  if (finalPlaces) results.finalPlaces = finalPlaces;

  if (groups && groups.length > 0) results.groups = groups;

  return results;
}

export function sanitiseSavedTournamentLibrary(
  input: JsonValue | SavedTournamentLibrary | undefined,
): SavedTournamentLibrary {
  if (!isRecord(input)) return emptySavedTournamentLibrary();
  const source = isRecord(input.entries) ? input.entries : {};
  const entries: Record<string, SavedTournamentEntry> = {};

  for (const [id, value] of Object.entries(source)) {
    if (!id || !isRecordKeySafe(id) || !isRecord(value)) continue;
    const name = isString(value.name) ? value.name.trim().slice(0, MAX_LABEL) : '';

    if (!name) continue;
    const setup = sanitiseSavedTournamentSetup(value.setup);

    // A shelf entry with nothing to create is noise the host cannot act on.
    if (rosterRows(rosterTexts(setup)) < (setup.format === 'radball' ? 3 : 2)) {
      continue;
    }

    const createdAt = isNumber(value.createdAt) ? value.createdAt : Date.now();

    const entry: SavedTournamentEntry = {
      id,
      name,
      setup,
      createdAt,
      updatedAt: isNumber(value.updatedAt) ? value.updatedAt : createdAt,
    };

    if (value.category === 'finished') entry.category = 'finished';

    if (isString(value.finishedTournamentId)) entry.finishedTournamentId = value.finishedTournamentId;

    if (isNumber(value.finishedAt)) entry.finishedAt = value.finishedAt;

    const archived = sanitiseArchivedResults(value.results);

    if (archived) entry.results = archived;
    entries[id] = entry;
  }

  // The first name to claim a spelling keeps it, so two cards that say the same
  // thing can never leave the host choosing between identical entries.
  const claimed = new Set<string>();

  for (const id of Object.keys(entries)) {
    const entry = entries[id];

    if (!entry) continue;
    const key = entry.name.toLowerCase();

    if (claimed.has(key)) {
      delete entries[id];
      continue;
    }

    claimed.add(key);
  }

  const order = Array.isArray(input.order)
    ? input.order.filter((id): id is string => isString(id) && Boolean(entries[id]))
    : [];

  const seen = new Set(order);

  for (const id of Object.keys(entries)) {
    if (!seen.has(id)) order.push(id);
  }

  return { entries, order };
}
