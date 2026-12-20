/**
 * The display screen switcher, at the validation boundary.
 *
 * Each field display (`/display/1`, ...) is switched independently between
 * game, clock, standings and the other screens, with the combined display
 * (`/display`) as the hall-wide fallback. The risk this guards is a bad or
 * unknown value reaching a TV that then renders nothing. Both doors are
 * checked: the dedicated command the dashboards send, and the settings patch
 * the settings page would send.
 *
 * The end-to-end permission story -- a field operator allowed on their own
 * display, refused on another field's, a spectator refused -- lives in
 * `tests/access.test.ts`, where a real server is running.
 */
import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../src/shared/commands';
import { validateSettingsPatch } from '../src/shared/protocol';
import { DEFAULT_SETTINGS } from '../src/backend/tournament/defaults';
import {
  CLOCK_STYLES,
  DISPLAY_SCREENS,
  INFO_SCREENS,
  displayFontScaleFor,
  displayMessageFor,
  displayScreenFor,
  infosScreenFor,
  publicDisplayScreenOf,
  isDisplayScreen,
  screenAtBreak,
  type JsonValue,
  type MatchState,
  type Settings,
} from '../src/shared/types';
import { rawJson } from './helpers';

describe('the display screen value', () => {
  it('lists every screen, in the order a switcher shows them', () => {
    expect(DISPLAY_SCREENS).toEqual([
      'scores',
      'pause',
      'logo',
      'clock',
      'standings',
      'results',
      'rotation',
    ]);
  });

  it('recognises its own values and nothing else', () => {
    for (const screen of DISPLAY_SCREENS) expect(isDisplayScreen(screen)).toBe(true);

    for (const bad of ['', 'SCORES', 'score', 'tv', null, 7, {}, []]) {
      expect(isDisplayScreen(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('defaults to the score board, so an untouched hall and website are unchanged', () => {
    expect(DEFAULT_SETTINGS.displayScreen).toBe('scores');
    expect(DEFAULT_SETTINGS.publicDisplayScreen).toBe('scores');
    expect(DEFAULT_SETTINGS.displayMessage).toBeNull();
    // 100% keeps every display at the size the projector layout was drawn for.
    expect(DEFAULT_SETTINGS.displayFontScalePct).toBe(100);
  });
});

describe('the Infos wall', () => {
  it('reads its own setting and defaults to the rotation', () => {
    expect(infosScreenFor(null)).toBe('rotation');
    expect(infosScreenFor({ displayScreens: {} })).toBe('rotation');
    expect(infosScreenFor({ displayScreens: { infos: 'standings' } })).toBe('standings');
    expect(infosScreenFor({ displayScreens: { infos: 'clock' } })).toBe('clock');
    // The wall can show the combined score board of all fields, but takes no
    // break: a pause notice written by a hand-edited file or an older build
    // falls back to the turn.
    expect(infosScreenFor({ displayScreens: { infos: 'scores' } })).toBe('scores');
    expect(infosScreenFor({ displayScreens: { infos: 'pause' } })).toBe('rotation');
    expect(infosScreenFor({ displayScreens: { infos: 'nope' } })).toBe('rotation');
  });

  it('is switched by the ordinary screen command, without the pause notice', () => {
    for (const screen of INFO_SCREENS) {
      const result = COMMANDS['display.setScreen'].validate({ screen, target: 'infos' });
      expect(result.ok, screen).toBe(true);

      if (result.ok) expect(result.value.target).toBe('infos');
    }

    expect(INFO_SCREENS).toContain('scores');

    const pause = COMMANDS['display.setScreen'].validate({ screen: 'pause', target: 'infos' });
    expect(pause.ok).toBe(false);
  });
});

describe('the display.setScreen command', () => {
  it('is an operator command, not an admin one', () => {
    // The person who can see the match has paused is the operator at the field.
    expect(COMMANDS['display.setScreen'].permission).toBe('operator');
    // Per-field targets are enforced in dispatch against the session scope, so
    // no static field scope to satisfy here.
    expect(COMMANDS['display.setScreen'].fieldScoped).toBe(false);
  });

  it('accepts every screen', () => {
    for (const screen of DISPLAY_SCREENS) {
      const result = COMMANDS['display.setScreen'].validate({ screen });
      expect(result.ok, screen).toBe(true);
    }
  });

  it('refuses a screen it does not know', () => {
    for (const bad of [undefined, null, '', 'score', 'SCORES', 7, {}]) {
      const result = COMMANDS['display.setScreen'].validate(rawJson({ screen: bad }));
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('targets one field display or the combined display', () => {
    for (const target of [undefined, null, '', 'both', 'all', 'combined']) {
      const result = COMMANDS['display.setScreen'].validate(rawJson({ screen: 'clock', target }));
      expect(result.ok, JSON.stringify(target)).toBe(true);

      if (result.ok) expect('target' in result.value).toBe(false);
    }

    for (const target of ['1', '2', '8']) {
      const result = COMMANDS['display.setScreen'].validate({ screen: 'clock', target });
      expect(result.ok, target).toBe(true);

      if (result.ok) expect(result.value.target).toBe(target);
    }

    for (const bad of ['0', '9', 'field-1', 7, {}]) {
      const result = COMMANDS['display.setScreen'].validate({ screen: 'clock', target: bad });
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('carries an optional message and treats blank as clearing it', () => {
    const withMessage = COMMANDS['display.setScreen'].validate({ screen: 'pause', message: 'Halbzeit' });
    expect(withMessage.ok && withMessage.value.message).toBe('Halbzeit');

    const cleared = COMMANDS['display.setScreen'].validate({ screen: 'pause', message: '' });
    expect(cleared.ok && cleared.value.message).toBeNull();

    const removed = COMMANDS['display.setScreen'].validate({ screen: 'pause', message: null });
    expect(removed.ok && removed.value.message).toBeNull();

    // Omitted stays omitted: switching screens must not reset the text.
    const omitted = COMMANDS['display.setScreen'].validate({ screen: 'pause' });
    expect(omitted.ok && 'message' in omitted.value).toBe(false);

    const tooLong = COMMANDS['display.setScreen'].validate({ screen: 'pause', message: 'x'.repeat(161) });
    expect(tooLong.ok).toBe(false);
  });
});

describe('the display.setClockStyle command', () => {
  it('is an operator command, like the screen switch it belongs to', () => {
    expect(COMMANDS['display.setClockStyle'].permission).toBe('operator');
    expect(COMMANDS['display.setClockStyle'].fieldScoped).toBe(false);
  });

  it('accepts every clock style and refuses anything else', () => {
    for (const style of CLOCK_STYLES) {
      const result = COMMANDS['display.setClockStyle'].validate({ style });
      expect(result.ok, style).toBe(true);

      if (result.ok) expect(result.value.style).toBe(style);
    }

    for (const bad of [undefined, null, '', 'sundial', 'ANALOG', 7, {}]) {
      const result = COMMANDS['display.setClockStyle'].validate(rawJson({ style: bad }));
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the display.setPublicScreen command', () => {
  it('reads as the board when a snapshot predates the setting', () => {
    expect(publicDisplayScreenOf({ publicDisplayScreen: 'clock' })).toBe('clock');
    expect(publicDisplayScreenOf({ publicDisplayScreen: 'switch' })).toBe('switch');
    expect(publicDisplayScreenOf({ publicDisplayScreen: 'tv' })).toBe('scores');
    expect(publicDisplayScreenOf(null)).toBe('scores');
  });

  it('is an admin command: publishing to the public site is a desk decision', () => {
    expect(COMMANDS['display.setPublicScreen'].permission).toBe('admin');
    expect(COMMANDS['display.setPublicScreen'].fieldScoped).toBe(false);
  });

  it('accepts every screen and refuses anything else', () => {
    for (const screen of [...DISPLAY_SCREENS, 'switch']) {
      const result = COMMANDS['display.setPublicScreen'].validate({ screen });
      expect(result.ok, screen).toBe(true);

      if (result.ok) expect(result.value).toEqual({ screen });
    }

    for (const bad of [undefined, null, '', 'score', 'SCORES', 7, {}]) {
      const result = COMMANDS['display.setPublicScreen'].validate(rawJson({ screen: bad }));
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the settings patch door', () => {
  it('accepts the public website screen as an ordinary setting', () => {
    const screen = validateSettingsPatch({ publicDisplayScreen: 'clock' }, DEFAULT_SETTINGS);
    expect(screen.ok && screen.value.publicDisplayScreen).toBe('clock');

    const switchable = validateSettingsPatch({ publicDisplayScreen: 'switch' }, DEFAULT_SETTINGS);
    expect(switchable.ok && switchable.value.publicDisplayScreen).toBe('switch');

    const bad = validateSettingsPatch({ publicDisplayScreen: 'tv' }, DEFAULT_SETTINGS);
    expect(bad.ok).toBe(false);
  });

  it('accepts a screen and a message as ordinary settings', () => {
    const screen = validateSettingsPatch({ displayScreen: 'standings' }, DEFAULT_SETTINGS);
    expect(screen.ok && screen.value.displayScreen).toBe('standings');

    const message = validateSettingsPatch({ displayMessage: 'Nächste Spiele um 14:00' }, DEFAULT_SETTINGS);
    expect(message.ok && message.value.displayMessage).toBe('Nächste Spiele um 14:00');

    const cleared = validateSettingsPatch({ displayMessage: null }, DEFAULT_SETTINGS);
    expect(cleared.ok && cleared.value.displayMessage).toBeNull();
  });

  it('refuses an unknown screen server-side', () => {
    for (const bad of ['nope', 'SCORES', 7]) {
      const result = validateSettingsPatch({ displayScreen: bad }, DEFAULT_SETTINGS);
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('accepts a new screen against a state saved before the setting existed', () => {
    // A backup from an older build has no displayScreen; the patch must still go
    // through rather than tripping over the missing key.
    const { displayScreen: _absentScreen, displayMessage: _absentMessage, ...legacy } = DEFAULT_SETTINGS;
    // SAFETY: legacy is DEFAULT_SETTINGS minus the two newer keys — an older build's settings; validateSettingsPatch reads only accentColor from `current`
    const result = validateSettingsPatch({ displayScreen: 'clock' }, legacy as Settings);
    expect(result.ok && result.value.displayScreen).toBe('clock');
  });

  it('takes the break length as ordinary settings', () => {
    const result = validateSettingsPatch({ breakDurationSec: 180 }, DEFAULT_SETTINGS);
    expect(result.ok && result.value.breakDurationSec).toBe(180);

    // Zero means no wait; only a negative length or one past the hour is refused.
    expect(validateSettingsPatch({ breakDurationSec: 0 }, DEFAULT_SETTINGS).ok).toBe(true);

    for (const bad of [-60, 3601, 'abc', null]) {
      const refused = validateSettingsPatch({ breakDurationSec: bad }, DEFAULT_SETTINGS);
      expect(refused.ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('per-field resolution', () => {
  it('falls back to the combined screen until a field picks its own', () => {
    const settings = { ...DEFAULT_SETTINGS, displayScreen: 'scores' };
    expect(displayScreenFor(settings, '1')).toBe('scores');
    expect(displayScreenFor(settings, 'both')).toBe('scores');

    const perField = {
      ...settings,
      displayScreens: { '1': 'clock', '2': 'standings' },
    };

    expect(displayScreenFor(perField, '1')).toBe('clock');
    expect(displayScreenFor(perField, '2')).toBe('standings');
    // The combined display is unaffected by per-field picks.
    expect(displayScreenFor(perField, 'both')).toBe('scores');
    // Unknown values read as the fallback, never as nothing.
    expect(displayScreenFor({ displayScreen: 'nope' }, '1')).toBe('scores');
    expect(displayScreenFor({ displayScreen: 'clock', displayScreens: { '1': 'nope' } }, '1')).toBe('clock');
  });

  it('resolves the pause/logo caption per field', () => {
    const settings = { ...DEFAULT_SETTINGS, displayScreen: 'pause', displayMessage: 'Halbzeit' };
    expect(displayMessageFor(settings, '1')).toBe('Halbzeit');
    const perField = { ...settings, displayMessages: { '1': 'Pause auf Feld 1' } };
    expect(displayMessageFor(perField, '1')).toBe('Pause auf Feld 1');
    expect(displayMessageFor(perField, '2')).toBe('Halbzeit');
    expect(displayMessageFor(perField, 'both')).toBe('Halbzeit');
  });
});

describe('the pause notice on a field screen', () => {
  it('puts the pause notice up while the match is at halftime', () => {
    // The board is what a field's screen shows by default, and the halftime
    // break is the moment the hall has to be told the game stopped.
    expect(screenAtBreak('scores', 'HALFTIME')).toBe('pause');
  });

  it('keeps the score board up while a running half is paused', () => {
    // Zeitstopp / Timestopp holds the clock; the board stays up and the
    // label above the clock says the time is stopped.
    expect(screenAtBreak('scores', 'PAUSED')).toBe('scores');
  });

  it('leaves a screen the host chose on purpose alone', () => {
    // The break does not take over the wall clock, the crest or the tables.
    for (const matchState of ['HALFTIME', 'PAUSED'] as const) {
      for (const screen of ['clock', 'logo', 'standings', 'results', 'pause'] as const) {
        expect(screenAtBreak(screen, matchState), `${matchState} ${screen}`).toBe(screen);
      }
    }
  });

  it('shows the board whenever the match is not paused', () => {
    const states: (MatchState | null | undefined)[] = [
      'READY',
      'ASSIGNED',
      'RUNNING',
      'FINISHED',
      'CANCELLED',
      null,
      undefined,
    ];

    for (const state of states) {
      expect(screenAtBreak('scores', state), String(state)).toBe('scores');
    }
  });

  it('cannot leave a field stuck on the pause notice', () => {
    // A match that is cancelled or taken off the field is no longer at the
    // break, so the wall goes back to what it was showing.
    expect(screenAtBreak('scores', 'CANCELLED')).toBe('scores');
    expect(screenAtBreak('scores', 'FINISHED')).toBe('scores');
    expect(screenAtBreak('scores', null)).toBe('scores');
  });
});

describe('the clock style', () => {
  it('accepts the three styles in a settings patch and defaults to the hall clock', () => {
    for (const style of CLOCK_STYLES) {
      const result = validateSettingsPatch({ clockStyle: style }, DEFAULT_SETTINGS);
      expect(result.ok, style).toBe(true);

      if (result.ok) expect(result.value.clockStyle).toBe(style);
    }

    expect(validateSettingsPatch({ clockStyle: 'sundial' }, DEFAULT_SETTINGS).ok).toBe(false);
    expect(DEFAULT_SETTINGS.clockStyle).toBe('classic');
  });
});

describe('the public website language', () => {
  it('accepts English, German and null for "like the hall", and nothing else', () => {
    for (const value of ['en', 'de', null]) {
      const result = validateSettingsPatch({ publicLanguage: value }, DEFAULT_SETTINGS);

      expect(result.ok, String(value)).toBe(true);

      if (result.ok) expect(result.value.publicLanguage).toBe(value);
    }

    for (const bad of ['fr', 1, {}]) {
      expect(validateSettingsPatch({ publicLanguage: bad }, DEFAULT_SETTINGS).ok, JSON.stringify(bad)).toBe(false);
    }

    expect(DEFAULT_SETTINGS.publicLanguage).toBeNull();
  });
});

describe('the display text size', () => {
  it('accepts whole percentages in the 75..150 range and nothing outside it', () => {
    for (const pct of [75, 80, 100, 125, 150]) {
      const result = validateSettingsPatch({ displayFontScalePct: pct }, DEFAULT_SETTINGS);

      expect(result.ok, String(pct)).toBe(true);

      if (result.ok) expect(result.value.displayFontScalePct).toBe(pct);
    }

    for (const bad of [74, 151, 0, null, 'big', {}]) {
      expect(validateSettingsPatch({ displayFontScalePct: bad }, DEFAULT_SETTINGS).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('gives each field its own size and falls back to the hall-wide one', () => {
    const settings = { displayFontScalePct: 120, displayFontScales: { '1': 140, '2': 90 } };

    expect(displayFontScaleFor(settings, '1')).toBe(140);
    expect(displayFontScaleFor(settings, '2')).toBe(90);
    expect(displayFontScaleFor(settings, '3')).toBe(120);
    expect(displayFontScaleFor({ displayFontScalePct: 120, displayFontScales: { '1': 'big' } }, '1')).toBe(120);
    expect(displayFontScaleFor(null, '1')).toBe(100);
    expect(DEFAULT_SETTINGS.displayFontScales).toEqual({});
  });

  it('accepts a per-field map of whole percentages and refuses unknown keys or values', () => {
    const result = validateSettingsPatch({ displayFontScales: { '1': 90, '2': 130 } }, DEFAULT_SETTINGS);

    expect(result.ok).toBe(true);

    if (result.ok) expect(result.value.displayFontScales).toEqual({ '1': 90, '2': 130 });

    const bads: JsonValue[] = [{ '9': 100 }, { infos: 100 }, { '1': 60 }, { '1': 151 }, { '1': 'big' }, [], 'wide'];

    for (const bad of bads) {
      expect(
        validateSettingsPatch({ displayFontScales: bad }, DEFAULT_SETTINGS).ok,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });
});
