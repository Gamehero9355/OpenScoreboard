/**
 * Pure view helpers over the team library. Nothing here recalculates anything:
 * the server owns the library, the browser only arranges and formats it, plus
 * the CSV parsing the bulk-entry box needs.
 */
import {
  RADBALL_AGE_CATEGORIES,
  isRadballAgeCategory,
  orderedLibraryTeams,
  type RadballAgeCategory,
  type TeamLibrary,
  type TeamLibraryEntry,
} from '../../shared/types';
import { tr, type MessageKey, type MessageParams } from './i18n';

/**
 * A `t()` bound to one locale, threaded into the label helpers below.
 *
 * Optional, for the same reason as in `lib/radball.ts`: these helpers are pure
 * and are called from tests and from places with no React in scope, so English
 * stays the default and the page passes the translator in.
 */
export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** The tabs the library is sorted into. "all" is a view, never a filing. */
export type AgeGroupTab = RadballAgeCategory | 'all';

export const AGE_GROUP_TABS: AgeGroupTab[] = ['all', ...RADBALL_AGE_CATEGORIES];

export const DEFAULT_AGE_GROUP: RadballAgeCategory = 'ELITE';

/**
 * What an age group means in one line, for the sidebar and the add form.
 *
 * The two catalogue entries carry the whole sentence: `radball.eliteNoLimit` for
 * the open class and `radball.underAge` for the rest, with the year count derived
 * from the identifier exactly as before.
 */
export function ageGroupLabel(age: RadballAgeCategory, t?: Translate): string {
  if (age === 'ELITE') return t ? t('radball.eliteNoLimit') : 'Elite · no age limit';
  const years = Number(age.slice(1));

  return t ? t('radball.underAge', { age, years }) : `${age} · under ${years}`;
}

/** Every team, in the host's own order. */
export function libraryTeams(library: TeamLibrary | null | undefined): TeamLibraryEntry[] {
  return orderedLibraryTeams(library);
}

/** The teams filed under one age group, in the host's own order. */
export function teamsInAgeGroup(
  library: TeamLibrary | null | undefined,
  age: RadballAgeCategory,
): TeamLibraryEntry[] {
  return libraryTeams(library).filter((entry) => entry.ageCategory === age);
}

export function teamsForTab(library: TeamLibrary | null | undefined, tab: AgeGroupTab): TeamLibraryEntry[] {
  if (tab === 'all') return libraryTeams(library);

  return teamsInAgeGroup(library, tab);
}

/** How many teams each tab holds, for the count in the tab label. */
export function ageGroupCounts(library: TeamLibrary | null | undefined): Record<AgeGroupTab, number> {
  // Mirrors AGE_GROUP_TABS; the Record annotation makes a missed tab a compile error.
  const counts: Record<AgeGroupTab, number> = {
    all: 0,
    U11: 0,
    U13: 0,
    U15: 0,
    U17: 0,
    U19: 0,
    U23: 0,
    ELITE: 0,
  };

  for (const entry of libraryTeams(library)) {
    counts[entry.ageCategory] += 1;
    counts.all += 1;
  }

  return counts;
}

/**
 * The line under a squad's name in a picture list: its two riders, then its club.
 *
 * Empty when the squad has neither. The library lets a squad be filed before its
 * riders are known, and " & " with nothing on either side of it says nothing.
 */
export function libraryTeamDetail(entry: TeamLibraryEntry): string {
  return [entry.players.filter(Boolean).join(' & '), entry.club ?? ''].filter(Boolean).join(' · ');
}

export function teamLabel(entry: TeamLibraryEntry): string {
  const [first, second] = entry.players;

  if (!first && !second) return entry.name;

  if (!first || !second) return first || second;

  return `${first} & ${second}`;
}

/* ------------------------------------------------------------------ */
/* Bulk entry                                                          */
/* ------------------------------------------------------------------ */

export interface ParsedLibraryTeam {
  name: string;
  club: string | null;
  /** Either name may be empty: the players are optional, the team is not. */
  players: [string, string];
  ageCategory: RadballAgeCategory;
  /** Crest file name from the host's logos folder, or null for the default. */
  logo: string | null;
  line: number;
}

export interface LibraryTeamIssue {
  line: number;
  message: string;
}

const NAME_HEADERS = new Set(['team', 'team name', 'name', 'mannschaft', 'verein']);

const COLUMN_HEADERS = new Set([
  'club',
  'player 1',
  'player 2',
  'player one',
  'player two',
  'name 1',
  'name 2',
  'rider 1',
  'rider 2',
  'age',
  'age group',
  'age category',
  'logo',
  'crest',
  'image',
  'file',
  'filename',
  'u11',
  'u13',
  'u15',
  'u17',
  'u19',
  'u23',
  'elite',
]);

/** Split one line on `,` or `;`, honouring double-quoted cells. Shared with the
 * setup wizard, which parses the same paste formats. */
export function splitCsvLine(line: string): string[] {
  const separator = line.includes(';') && !line.includes(',') ? ';' : ',';
  const cells: string[] = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === separator) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current);

  return cells.map((cell) => cell.replace(/^\uFEFF/, '').trim());
}

/**
 * Read a bulk paste into squads.
 *
 * Accepted column orders, so a list exported from a club sheet usually needs no
 * editing: `team, player 1, player 2`, `team, club, player 1, player 2`, and
 * either of those with a trailing age group and a trailing logo file name. The
 * age group falls back to whichever tab the host is on, which is what makes
 * "paste into U13" work.
 *
 * The logo column is recognised only in last place, after the age group, and
 * only when it looks like a file name the logos folder serves. That is the
 * shape `libraryCsv` writes, so an export round-trips. A hand-typed sheet
 * without the column keeps parsing exactly as before, and a name that merely
 * ends in `.png` is never filed as a crest by accident.
 */
export function parseLibraryTeams(raw: string, fallbackAge: RadballAgeCategory = DEFAULT_AGE_GROUP): ParsedLibraryTeam[] {
  const out: ParsedLibraryTeam[] = [];
  raw.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const cells = splitCsvLine(line.trim());
    // Skip a header row, but only when column 1 names the team *and* another
    // column names a field -- otherwise a squad called "U13" would vanish.
    const lowered = cells.map((cell) => cell.toLowerCase());

    if (NAME_HEADERS.has(lowered[0] ?? '') && lowered.slice(1).some((cell) => COLUMN_HEADERS.has(cell))) {
      return;
    }

    // A crest and an age group both sit behind the players, in that order.
    // A row may carry either, both, or neither. An export always writes both
    // trailing cells (age group, then logo, possibly empty), so a team with
    // no crest still ends in an empty logo cell and its age group sits one
    // cell earlier. The empty logo cell has to come off first, or
    // `parseAgeCell` refuses it and the team is filed under the tab the host
    // happened to be on instead of the group it was exported under.
    let rest = cells;
    let trailingLogo: string | null = null;
    const lastCell = cells[cells.length - 1] ?? '';
    const secondLastCell = cells[cells.length - 2] ?? '';

    if (cells.length >= 5 && parseLogoCell(lastCell)) {
      trailingLogo = parseLogoCell(lastCell);
      rest = cells.slice(0, -1);
    } else if (cells.length >= 6 && lastCell.trim() === '' && parseAgeCell(secondLastCell)) {
      // The empty sixth cell of an export row: a missing crest, not a column
      // that was never there. Dropping it lets the age group be read next.
      rest = cells.slice(0, -1);
    }

    // The age group is only ever read behind a four-cell body, as before:
    // a three-column row whose second player happens to be called "U15" is
    // a player, not a filing label.
    const trailingAge = cells.length >= 5 && rest.length >= 5 ? parseAgeCell(rest[rest.length - 1] ?? '') : null;
    const body = trailingAge ? rest.slice(0, -1) : rest;
    const hasClub = body.length >= 4;
    const name = (body[0] ?? '').trim();
    const club = hasClub ? (body[1] ?? '').trim() || null : null;

    const players: [string, string] = hasClub
      ? [(body[2] ?? '').trim(), (body[3] ?? '').trim()]
      : [(body[1] ?? '').trim(), (body[2] ?? '').trim()];

    out.push({
      name,
      club,
      players,
      ageCategory: trailingAge ?? fallbackAge,
      logo: trailingLogo,
      line: index + 1,
    });
  });

  return out;
}

/**
 * A trailing logo file name, or null. The same fences the server puts on a
 * crest (`parseLogoName` in `src/shared/commands.ts`): a bare file name, at
 * most 120 characters, with an image extension the logos folder serves. A
 * cell that fails any of them is not a crest -- it stays in the row, where it
 * is read as a player or an unreadable age group, exactly as before.
 */
function parseLogoCell(value: string): string | null {
  const trimmed = value.trim();

  if (!trimmed || trimmed.length > 120) return null;

  if (/[\\/]/.test(trimmed) || trimmed === '.' || trimmed === '..') return null;

  if (!/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(trimmed)) return null;

  return trimmed;
}

function parseAgeCell(value: string): RadballAgeCategory | null {
  const normalised = value.trim().toUpperCase().replace(/\s+/g, '');

  if (isRadballAgeCategory(normalised)) return normalised;
  // "U13", "U-13" and "13" all mean the same sheet column.
  const numeric = /^U?-?(\d{1,2})$/.exec(normalised);

  if (numeric) {
    const candidate = `U${numeric[1]}`;

    if (isRadballAgeCategory(candidate)) return candidate;
  }

  return null;
}

/**
 * Per-row problems, so the host fixes the paste before anything is filed.
 *
 * `t` reaches only the catalogue entries named outright. The players are
 * optional -- a squad can be filed before its duo is known -- so a missing
 * name is not an issue; only a doubled player and over-long names are.
 * A repeated team name is only an issue inside one age group: the same name
 * may be filed under U11 and under U13.
 */
export function libraryTeamIssues(teams: ParsedLibraryTeam[], t?: Translate): LibraryTeamIssue[] {
  const issues: LibraryTeamIssue[] = [];
  const say = (key: MessageKey, params?: MessageParams) => (t ? t(key, params) : tr(key, params));
  // Keyed by name and age group, because the same name may sit in two groups.
  const names = new Map<string, { name: string; age: RadballAgeCategory; lines: number[] }>();

  for (const team of teams) {
    const add = (message: string) => issues.push({ line: team.line, message });

    if (!team.name) add(say('teams.err.nameColumn'));
    else if (team.name.length > 60) add(say('teams.err.nameLong'));

    if (team.club && team.club.length > 60) add(say('teams.err.clubLong'));

    if (team.players[0] && team.players[1] && team.players[0].toLowerCase() === team.players[1].toLowerCase()) {
      add(say('teams.err.differentPlayers'));
    } else if (team.players.some((player) => player.length > 60)) {
      add(say('teams.err.playerNamesLong'));
    }

    if (team.logo && team.logo.length > 120) add(say('teams.err.logoLong'));


    if (team.name) {
      const key = `${team.name.toLowerCase()}|${team.ageCategory}`;
      const seen = names.get(key);

      if (seen) seen.lines.push(team.line);
      else names.set(key, { name: team.name, age: team.ageCategory, lines: [team.line] });
    }
  }

  for (const dup of names.values()) {
    if (dup.lines.length < 2) continue;
    issues.push({
      line: dup.lines[1] ?? 0,
      message: say('teams.err.duplicateName', {
        name: dup.name,
        age: dup.age,
        count: dup.lines.length,
      }),
    });
  }

  return issues;
}

/**
 * A single sentence naming the first thing to fix.
 *
 * The message itself arrives already translated from `libraryTeamIssues`; "Line"
 * has no catalogue entry, so it stays as it was.
 */
export function libraryIssueSummary(issues: LibraryTeamIssue[]): string {
  if (issues.length === 0) return '';
  const first = issues[0];
  const rest = issues.length - 1;

  return rest > 0
    ? tr('teams.lineSummaryMore', { line: first.line, message: first.message, n: rest })
    : tr('teams.lineSummary', { line: first.line, message: first.message });
}

/** The header row of a library export, so a club sheet can be read back. */
export const LIBRARY_CSV_HEADER = 'team,club,player 1,player 2,age group,logo';

/**
 * Render the whole library as one CSV text, in library order.
 *
 * This is the move-to-another-device shape: `parseLibraryTeams` reads it back
 * unchanged, crest file names included, so exporting on the old host and
 * importing on the new one restores the same squads. The crest file itself
 * still lives in the host's logos folder, which the export cannot carry -- the
 * name travels, the picture has to be copied with it.
 *
 * An empty library exports as the header alone, which the import refuses
 * ("paste at least one team"); that is deliberate, so a blank file can never
 * wipe a shelf by being read as a replace.
 */
export function libraryCsv(entries: TeamLibraryEntry[]): string {
  const lines = entries.map((entry) =>
    [entry.name, entry.club ?? '', entry.players[0], entry.players[1], entry.ageCategory, entry.logo ?? '']
      .map((cell) => csvCell(cell))
      .join(','),
  );

  return [LIBRARY_CSV_HEADER, ...lines].join('\n');
}

/** File name for a library export: all teams, or one age group. */
export function libraryCsvFileName(age?: RadballAgeCategory): string {
  return age ? `team-library-${age.toLowerCase()}.csv` : 'team-library.csv';
}

/* ------------------------------------------------------------------ */
/* Library -> tournament roster lines                                  */
/* ------------------------------------------------------------------ */

/** Quote a cell only when it would otherwise break the column split. */
export function csvCell(value: string): string {
  return /[,;"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Render library teams as roster lines the setup wizard can paste straight in.
 * The output is exactly what `parseRadballTeams` reads back: a club column only
 * when there is a club, otherwise the shorter three-column form.
 *
 * A crest rides along as a trailing fifth column whenever the squad has one.
 * It has to travel through this text because that text *is* the roster -- the
 * wizard's draft, the saved setup and the tournament create all go through the
 * same lines -- and a logo stored only on the library entry would stop existing
 * the moment a squad was copied onto a field.
 */
export function libraryRosterLines(entries: TeamLibraryEntry[]): string[] {
  return entries.map((entry) => {
    const cells = entry.club
      ? [entry.name, entry.club, entry.players[0], entry.players[1]]
      : [entry.name, entry.players[0], entry.players[1]];

    if (entry.logo) cells.push(entry.logo);

    return cells.map(csvCell).join(',');
  });
}

/**
 * Render library squads as participant lines the generic roster box reads.
 *
 * The output is what `parseParticipants` parses back -- `name, team` -- so a
 * squad picked off the shelf lands in a knockout or a manual schedule exactly as
 * if the host had typed its name and club.
 *
 * The club is the *team* column, which is the only field a generic roster has for
 * an affiliation. A crest rides along as the fourth column behind an empty seed
 * slot, for the same reason `libraryRosterLines` carries one: the roster text is
 * the only thing that survives the copy -- the wizard's draft, the saved setup
 * and the create command all read the same lines -- and a logo left behind on the
 * library entry would silently stop existing the moment a squad was picked.
 */
export function libraryParticipantLines(entries: TeamLibraryEntry[]): string[] {
  return entries.map((entry) => {
    const cells = [entry.name, entry.club ?? ''];

    if (entry.logo) cells.push('', entry.logo);

    return cells.map(csvCell).join(',');
  });
}

/**
 * Append picked library squads to a group's roster text.
 *
 * `usedKeys` holds the participant keys already placed in *any* group, in the
 * wizard's `name|team` lower-case form, so one squad can never be copied into
 * two groups. Keys are added for the entries in this call as well, so picking
 * the same squad twice in one go adds it once. The caller owns the CSV and
 * decides which group it lands in; this helper only produces the new text.
 */
export function appendLibraryTeamsToGroupCsv(
  entries: TeamLibraryEntry[],
  existingCsv: string,
  usedKeys: ReadonlySet<string>,
) {
  const seen = new Set(usedKeys);
  const pickable: TeamLibraryEntry[] = [];
  let skipped = 0;

  for (const entry of entries) {
    if (!entry.name.trim()) {
      skipped += 1;
      continue;
    }

    const key = `${entry.name.toLowerCase()}|${(entry.club ?? '').toLowerCase()}`;

    if (seen.has(key)) {
      skipped += 1;
      continue;
    }

    seen.add(key);
    pickable.push(entry);
  }

  const lines = libraryParticipantLines(pickable);
  const csv = existingCsv.trim() ? `${existingCsv.trim()}\n${lines.join('\n')}` : lines.join('\n');

  return { csv, added: lines.length, skipped };
}
