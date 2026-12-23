/**
 * Real-time protocol helpers shared by the server (validation) and the client
 * (construction). The server never trusts a browser message: every field is
 * checked before it reaches the tournament engine.
 */
import type { ClientHelloMessage, ClientMessage, DisplayScreen, FieldId, JsonValue, Settings } from './types';
import {
  CLOCK_STYLES,
  DISPLAY_FONTS,
  DISPLAY_LETTER_SPACINGS,
  DISPLAY_LINE_SPACINGS,
  DISPLAY_SCREENS,
  INFO_SCREENS,
  INFOS_TARGET,
  PUBLIC_DISPLAY_SCREENS,
  MAX_BREAK_DURATION_SEC,
  MAX_DISPLAY_FONT_SCALE_PCT,
  MIN_DISPLAY_FONT_SCALE_PCT,
  MAX_FIELDS,
  MIN_BREAK_DURATION_SEC,
  MIN_FIELDS,
  PROTOCOL_VERSION,
  isBoolean,
  isClockStyle,
  isDisplayFont,
  isDisplayLetterSpacing,
  isDisplayLineSpacing,
  isDisplayScreen,
  isFieldId,
  isInfoScreen,
  isPublicDisplayScreen,
  isNumber,
  isRecord,
  isString,
} from './types';

export { isRecord };

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function valid<T>(value: T): ValidationResult<T> {
  return { ok: true, value };
}

export function invalid<T = never>(error: string): ValidationResult<T> {
  return { ok: false, error };
}

/* ------------------------------------------------------------------ */
/* Primitive guards                                                   */
/* ------------------------------------------------------------------ */

export function asString(value: JsonValue | undefined, max = 200): string | null {
  if (!isString(value)) return null;
  const trimmed = value.trim();

  if (trimmed.length === 0 || trimmed.length > max) return null;

  return trimmed;
}

/**
 * The one key that plain assignment cannot store: `record[key] = value` with
 * key `"__proto__"` moves the record's prototype instead of adding a property,
 * so a host-supplied id could make a library record poison every object in the
 * process. Every id that ends up as a record key must pass this check --
 * `reqId` applies it centrally, and the engine's own-property lookups are the
 * second belt behind it (a hand-edited backup does not go through validators).
 */
export function isRecordKeySafe(key: string): boolean {
  return key !== '__proto__';
}

export function asInt(value: JsonValue | undefined, min: number, max: number): number | null {
  const num = isNumber(value) ? value : isString(value) ? Number(value) : NaN;

  if (!Number.isFinite(num)) return null;
  const int = Math.trunc(num);

  if (int < min || int > max) return null;

  return int;
}

export function asNumber(value: JsonValue | undefined, min: number, max: number): number | null {
  const num = isNumber(value) ? value : isString(value) ? Number(value) : NaN;

  if (!Number.isFinite(num) || num < min || num > max) return null;

  return num;
}

export function asBool(value: JsonValue | undefined): boolean | null {
  if (isBoolean(value)) return value;

  if (value === 'true') return true;

  if (value === 'false') return false;

  return null;
}

export function asFieldId(value: JsonValue | undefined): FieldId | null {
  return isFieldId(value) ? value : null;
}

function asHexColor(value: JsonValue | undefined): string | null {
  const str = asString(value, 32);

  if (!str) return null;

  return /^#[0-9a-fA-F]{3,8}$/.test(str) ? str : null;
}

/* ------------------------------------------------------------------ */
/* Client message parsing                                             */
/* ------------------------------------------------------------------ */

export function parseClientMessage(raw: string, maxBytes: number): ValidationResult<ClientMessage> {
  if (raw.length === 0) return invalid('Empty message');

  if (raw.length > maxBytes) return invalid('Message too large');
  let parsed: JsonValue;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return invalid('Message is not valid JSON');
  }

  if (!isRecord(parsed)) return invalid('Message must be an object');
  const t = parsed.t;

  if (t === 'hello') {
    const protocol = asInt(parsed.protocol, 1, 1000);

    if (protocol === null) return invalid('hello.protocol must be an integer');

    const token =
      parsed.token === null || parsed.token === undefined ? null : asString(parsed.token, 128);

    if (parsed.token !== null && parsed.token !== undefined && token === null) {
      return invalid('hello.token must be a string when provided');
    }

    const topic =
      parsed.topic === null || parsed.topic === undefined ? undefined : asString(parsed.topic, 64);

    const clientLabel =
      parsed.clientLabel === null || parsed.clientLabel === undefined
        ? undefined
        : asString(parsed.clientLabel, 64);

    const readOnly = parsed.readOnly === undefined ? undefined : asBool(parsed.readOnly);

    if (parsed.readOnly !== undefined && readOnly === null) {
      return invalid('hello.readOnly must be a boolean');
    }

    const pin =
      parsed.pin === null || parsed.pin === undefined ? undefined : asString(parsed.pin, 12);

    if (parsed.pin !== undefined && parsed.pin !== null && (!pin || !/^[0-9]{4,8}$/.test(pin))) {
      return invalid('hello.pin must be 4-8 digits');
    }

    const hello: ClientHelloMessage = { t: 'hello', protocol, token };

    if (pin) hello.pin = pin;

    if (topic) hello.topic = topic;

    if (clientLabel) hello.clientLabel = clientLabel;

    if (readOnly) hello.readOnly = readOnly;

    return valid(hello);
  }

  if (t === 'resync') {
    const requestId =
      parsed.requestId === undefined ? undefined : asString(parsed.requestId, 64) ?? undefined;

    return valid({ t: 'resync', requestId });
  }

  if (t === 'ping') {
    return valid({ t: 'ping' });
  }

  if (t === 'cmd') {
    const requestId = asString(parsed.requestId, 64);

    if (!requestId) return invalid('cmd.requestId is required');
    const action = asString(parsed.action, 64);

    if (!action) return invalid('cmd.action is required');

    return valid({ t: 'cmd', requestId, action, payload: parsed.payload });
  }

  return invalid(`Unknown message type: ${String(t)}`);
}

/* ------------------------------------------------------------------ */
/* Settings validation (used by the settings API + engine)            */
/* ------------------------------------------------------------------ */

/**
 * A settings patch as it arrives on the wire: keys the sender chose, values as
 * parsed. The operator PIN travels inside the patch but is not a `Settings`
 * field (the secret lives in access.json), so the result carries it separately
 * and `settings.update` decides what to do with it.
 */
interface SettingsPatch {
  [key: string]: JsonValue;
}

export function validateSettingsPatch(
  patch: SettingsPatch,
  current: Settings,
): ValidationResult<Partial<Settings> & { operatorPin?: string | null }> {
  const out: Partial<Settings> & { operatorPin?: string | null } = {};
  const keys = Object.keys(patch);

  if (keys.length === 0) return invalid('Empty settings patch');

  if (keys.length > 40) return invalid('Too many settings in one request');

  for (const key of keys) {
    const raw = patch[key];

    switch (key) {
      case 'tournamentName': {
        const v = asString(raw, 80);

        if (!v) return invalid('tournamentName must be 1-80 characters');
        out.tournamentName = v;
        break;
      }

      case 'theme': {
        if (raw !== 'dark' && raw !== 'light') return invalid('theme must be dark or light');
        out.theme = raw;
        break;
      }

      case 'language': {
        // Optional on the wire so an older host that does not know the key can
        // still receive a patch mentioning it; rejected by value, not presence.
        if (raw === undefined) break;

        if (raw !== 'en' && raw !== 'de') return invalid('language must be en or de');
        out.language = raw;
        break;
      }

      case 'publicLanguage': {
        // Null means "the hall's language", so the Public Sync tab can hand the
        // website back to the hall without a second setting.
        if (raw === null || raw === undefined) {
          out.publicLanguage = null;
          break;
        }

        if (raw !== 'en' && raw !== 'de') return invalid('publicLanguage must be en, de or null');
        out.publicLanguage = raw;
        break;
      }

      case 'primaryColor': {
        const v = asHexColor(raw);

        if (!v) return invalid('primaryColor must be a hex colour');
        out.primaryColor = v;
        break;
      }

      case 'accentColor': {
        const v = asHexColor(raw);

        if (!v) return invalid('accentColor must be a hex colour');
        out.accentColor = v;
        break;
      }

      case 'logoDataUrl': {
        if (raw === null) {
          out.logoDataUrl = null;
          break;
        }

        const v = asString(raw, 400_000);

        if (!v || !/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/.test(v)) {
          return invalid('logoDataUrl must be a base64 image data URL or null');
        }

        out.logoDataUrl = v;
        break;
      }

      case 'showSponsorBar': {
        const v = asBool(raw);

        if (v === null) return invalid('showSponsorBar must be a boolean');
        out.showSponsorBar = v;
        break;
      }

      case 'invertDisplayColors': {
        const v = asBool(raw);

        if (v === null) return invalid('invertDisplayColors must be a boolean');
        out.invertDisplayColors = v;
        break;
      }

      case 'displayScreen': {
        if (!isDisplayScreen(raw)) return invalid(`displayScreen must be one of ${DISPLAY_SCREENS.join(', ')}`);
        out.displayScreen = raw;
        break;
      }

      case 'publicDisplayScreen': {
        if (!isPublicDisplayScreen(raw)) return invalid(`publicDisplayScreen must be one of ${PUBLIC_DISPLAY_SCREENS.join(', ')}`);
        out.publicDisplayScreen = raw;
        break;
      }

      case 'displayScreens': {
        if (raw === null || raw === undefined) break;

        if (!isRecord(raw)) return invalid('displayScreens must be an object');
        const maps: Record<string, DisplayScreen> = {};

        for (const [fieldId, screen] of Object.entries(raw)) {
          if (fieldId !== INFOS_TARGET && !isFieldId(fieldId)) {
            return invalid('displayScreens keys must be playing fields ("1".."8") or "infos"');
          }

          if (screen === null || screen === undefined) continue;

          // The Infos wall has no pause notice of its own, so it accepts the
          // combined score board and the informational screens only.
          if (fieldId === INFOS_TARGET) {
            if (!isInfoScreen(screen)) {
              return invalid(`displayScreens.infos must be one of ${INFO_SCREENS.join(', ')}`);
            }

            maps[fieldId] = screen;
            continue;
          }

          if (!isDisplayScreen(screen)) return invalid(`displayScreens[${fieldId}] must be one of ${DISPLAY_SCREENS.join(', ')}`);
          maps[fieldId] = screen;
        }

        out.displayScreens = maps;
        break;
      }

      case 'displayMessages': {
        if (raw === null || raw === undefined) break;

        if (!isRecord(raw)) return invalid('displayMessages must be an object');
        const maps: Record<string, string | null> = {};

        for (const [fieldId, message] of Object.entries(raw)) {
          if (fieldId !== INFOS_TARGET && !isFieldId(fieldId)) {
            return invalid('displayMessages keys must be playing fields ("1".."8") or "infos"');
          }

          if (message === null || message === '') {
            maps[fieldId] = null;
            continue;
          }

          const v = asString(message, 160);

          if (!v) return invalid(`displayMessages[${fieldId}] must be 160 characters or fewer`);
          maps[fieldId] = v;
        }

        out.displayMessages = maps;
        break;
      }

      case 'displayMessage': {
        // Null and the empty string both mean "no message", so clearing it is a
        // normal patch rather than something the settings page has to special-case.
        if (raw === null || raw === '') {
          out.displayMessage = null;
          break;
        }

        const v = asString(raw, 160);

        if (!v) return invalid('displayMessage must be 160 characters or fewer');
        out.displayMessage = v;
        break;
      }

      case 'clockStyle': {
        if (!isClockStyle(raw)) return invalid(`clockStyle must be one of ${CLOCK_STYLES.join(', ')}`);
        out.clockStyle = raw;
        break;
      }

      case 'displayFontScalePct': {
        const v = asInt(raw, MIN_DISPLAY_FONT_SCALE_PCT, MAX_DISPLAY_FONT_SCALE_PCT);

        if (v === null) {
          return invalid(
            `displayFontScalePct must be ${MIN_DISPLAY_FONT_SCALE_PCT}..${MAX_DISPLAY_FONT_SCALE_PCT}`,
          );
        }

        out.displayFontScalePct = v;
        break;
      }

      case 'displayFontScales': {
        if (raw === null || raw === undefined) break;

        if (!isRecord(raw)) return invalid('displayFontScales must be an object');
        const maps: Record<string, number> = {};

        for (const [fieldId, scale] of Object.entries(raw)) {
          if (!isFieldId(fieldId)) {
            return invalid('displayFontScales keys must be playing fields ("1".."8")');
          }

          if (scale === null || scale === undefined) continue;
          const v = asInt(scale, MIN_DISPLAY_FONT_SCALE_PCT, MAX_DISPLAY_FONT_SCALE_PCT);

          if (v === null) {
            return invalid(
              `displayFontScales[${fieldId}] must be ${MIN_DISPLAY_FONT_SCALE_PCT}..${MAX_DISPLAY_FONT_SCALE_PCT}`,
            );
          }

          maps[fieldId] = v;
        }

        out.displayFontScales = maps;
        break;
      }

      case 'displayFont': {
        if (!isDisplayFont(raw)) return invalid(`displayFont must be one of ${DISPLAY_FONTS.join(', ')}`);
        out.displayFont = raw;
        break;
      }

      case 'displayLetterSpacing': {
        if (!isDisplayLetterSpacing(raw)) {
          return invalid(`displayLetterSpacing must be one of ${DISPLAY_LETTER_SPACINGS.join(', ')}`);
        }

        out.displayLetterSpacing = raw;
        break;
      }

      case 'displayLineSpacing': {
        if (!isDisplayLineSpacing(raw)) {
          return invalid(`displayLineSpacing must be one of ${DISPLAY_LINE_SPACINGS.join(', ')}`);
        }

        out.displayLineSpacing = raw;
        break;
      }

      case 'defaultMatchDurationSec': {
        const v = asNumber(raw, 10, 24 * 60 * 60);

        if (v === null) return invalid('defaultMatchDurationSec must be 10..86400');
        out.defaultMatchDurationSec = v;
        break;
      }

      case 'breakDurationSec': {
        const v = asNumber(raw, MIN_BREAK_DURATION_SEC, MAX_BREAK_DURATION_SEC);

        if (v === null) {
          return invalid(`breakDurationSec must be ${MIN_BREAK_DURATION_SEC}..${MAX_BREAK_DURATION_SEC}`);
        }

        out.breakDurationSec = v;
        break;
      }

      case 'scoringIncrements': {
        if (!Array.isArray(raw)) return invalid('scoringIncrements must be an array');

        if (raw.length === 0 || raw.length > 6) return invalid('scoringIncrements needs 1..6 entries');
        const increments: number[] = [];

        for (const entry of raw) {
          const v = asInt(entry, -99, 99);

          if (v === null || v === 0) return invalid('Each increment must be an integer != 0');

          if (!increments.includes(v)) increments.push(v);
        }

        out.scoringIncrements = increments;
        break;
      }

      case 'winCondition': {
        if (raw !== 'manual' && raw !== 'points' && raw !== 'timer' && raw !== 'either') {
          return invalid('winCondition must be manual, points, timer or either');
        }

        out.winCondition = raw;
        break;
      }

      case 'maxScore': {
        if (raw === null) {
          out.maxScore = null;
          break;
        }

        const v = asInt(raw, 1, 100000);

        if (v === null) return invalid('maxScore must be null or 1..100000');
        out.maxScore = v;
        break;
      }

      case 'allowDraws': {
        const v = asBool(raw);

        if (v === null) return invalid('allowDraws must be a boolean');
        out.allowDraws = v;
        break;
      }

      case 'timerMode': {
        if (raw !== 'down' && raw !== 'up') return invalid('timerMode must be down or up');
        out.timerMode = raw;
        break;
      }

      case 'fieldNames': {
        if (!Array.isArray(raw) || raw.length < MIN_FIELDS || raw.length > MAX_FIELDS) {
          return invalid(`fieldNames must have ${MIN_FIELDS}..${MAX_FIELDS} entries`);
        }

        const names: string[] = [];

        for (const entry of raw) {
          const name = asString(entry, 24);

          if (!name) return invalid('Field names must be 1-24 characters');
          names.push(name);
        }

        out.fieldNames = names;
        break;
      }

      case 'autoLoadNext':
      case 'autoAssignNext':
      case 'autoBackupEnabled': {
        const v = asBool(raw);

        if (v === null) return invalid(`${key} must be a boolean`);
        out[key] = v;
        break;
      }

      case 'operatorPin': {
        if (raw === null || raw === '') {
          out.operatorPin = null;
          break;
        }

        const v = asString(raw, 12);

        if (!v || !/^[0-9]{4,8}$/.test(v)) return invalid('operatorPin must be 4-8 digits');
        out.operatorPin = v;
        break;
      }

      case 'port': {
        const v = asInt(raw, 1, 65535);

        if (v === null) return invalid('port must be 1..65535');
        out.port = v;
        break;
      }

      case 'advertisedHost': {
        if (raw === null || raw === '') {
          out.advertisedHost = null;
          break;
        }

        const v = asString(raw, 120);

        if (!v) return invalid('advertisedHost must be a hostname or null');
        out.advertisedHost = v;
        break;
      }

      case 'autoBackupIntervalMin': {
        const v = asInt(raw, 1, 24 * 60);

        if (v === null) return invalid('autoBackupIntervalMin must be 1..1440');
        out.autoBackupIntervalMin = v;
        break;
      }

      default:
        return invalid(`Unknown setting: ${key}`);
    }
  }

  // Guard rail: never let a patch disable the current theme colours silently
  if (out.primaryColor && !out.accentColor && out.primaryColor === current.accentColor) {
    return invalid('primaryColor and accentColor must differ');
  }

  return valid(out);
}

export { PROTOCOL_VERSION };
