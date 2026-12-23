import type { FieldState, Settings, TournamentState } from '../../shared/types';
import {
  DEFAULT_BREAK_DURATION_SEC,
  DEFAULT_DISPLAY_FONT,
  DEFAULT_DISPLAY_FONT_SCALE_PCT,
  DEFAULT_DISPLAY_LETTER_SPACING,
  DEFAULT_DISPLAY_LINE_SPACING,
  DEFAULT_FIELD_COUNT,
  defaultFieldNames,
  emptySavedTournamentLibrary,
  emptyTeamLibrary,
} from '../../shared/types';

export const DEFAULT_SETTINGS: Settings = {
  tournamentName: 'Local Tournament',
  // Absent means "not chosen yet", which the client reads as English. Keeping it
  // optional means a backup written before the setting existed loads unchanged.
  language: 'en',
  // The public site follows the hall until the host picks a language for it.
  publicLanguage: null,
  theme: 'dark',
  primaryColor: '#2f6fe4',
  accentColor: '#f1c21b',
  logoDataUrl: null,
  showSponsorBar: true,
  invertDisplayColors: false,
  // The score board is the display's default: a hall that never opens the new
  // screen switcher sees exactly the board it has always seen. Per-field
  // overrides start empty, so every field display falls back to this until the
  // host or its operator picks something else.
  displayScreen: 'scores',
  // The public mirror has its own choice: switching the hall's TVs never
  // changes what a spectator at home sees, and vice versa.
  publicDisplayScreen: 'scores',
  displayScreens: {},
  displayMessages: {},
  displayMessage: null,
  clockStyle: 'classic',
  displayFontScalePct: DEFAULT_DISPLAY_FONT_SCALE_PCT,
  displayFontScales: {},
  displayFont: DEFAULT_DISPLAY_FONT,
  displayLetterSpacing: DEFAULT_DISPLAY_LETTER_SPACING,
  displayLineSpacing: DEFAULT_DISPLAY_LINE_SPACING,
  defaultMatchDurationSec: 180,
  breakDurationSec: DEFAULT_BREAK_DURATION_SEC,
  scoringIncrements: [1, 2, 3],
  winCondition: 'manual',
  maxScore: null,
  allowDraws: false,
  timerMode: 'down',
  fieldNames: ['Field 1', 'Field 2'],
  autoLoadNext: true,
  autoAssignNext: false,
  operatorPinSet: false,
  port: 3000,
  advertisedHost: null,
  autoBackupEnabled: true,
  autoBackupIntervalMin: 15,
};

export function createField(id: string, name: string): FieldState {
  return {
    id,
    name,
    matchId: null,
    controlledBy: null,
    controlledSince: null,
  };
}

export function createEmptyState(settings?: Partial<Settings>): TournamentState {
  const merged: Settings = { ...DEFAULT_SETTINGS, ...settings };
  const names = merged.fieldNames.length > 0 ? merged.fieldNames : defaultFieldNames(DEFAULT_FIELD_COUNT);
  merged.fieldNames = [...names];
  const fields: TournamentState['fields'] = {};
  names.forEach((name, index) => {
    const id = String(index + 1);
    fields[id] = createField(id, name);
  });

  return {
    tournament: null,
    participants: {},
    participantOrder: [],
    matches: {},
    matchOrder: [],
    fields,
    settings: merged,
    radball: null,
    custom: null,
    teamLibrary: emptyTeamLibrary(),
    savedTournaments: emptySavedTournamentLibrary(),
    sourceSetup: null,
    fieldRuns: {},
    activeFieldId: null,
    events: [],
    seq: 0,
    updatedAt: Date.now(),
  };
}

export const MAX_EVENTS = 2000;

export const MAX_MATCH_HISTORY = 300;
