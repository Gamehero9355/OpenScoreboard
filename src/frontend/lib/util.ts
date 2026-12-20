/** Small browser-side helpers. No dependencies, no external calls. */

import { isRecord, isString, type JsonValue } from '../../shared/types';
import { formatDateTime as intlDateTime, intlTag, type Locale } from './i18n';
import { resolveAccess } from './token';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * A countdown readout. Rounds up: a 5:00 half shows 05:00 for its first full
 * second and reaches 00:00 only when the time is actually up, so the horn at
 * 00:00 and the display agree. Rounding down showed 00:00 during the last
 * whole second and made a horn on time look late.
 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * A time of day, optionally in the host's own format.
 *
 * The shape is deliberately unchanged -- `HH:MM:SS` in the local zone -- because
 * this is a score sheet, and a hall reads the seconds off the row rather than off
 * a prose phrase. `locale` only decides how the digits and separators are
 * written; it is optional so the screens not wired to the catalogue yet keep the
 * plain form, and so nothing that is not a rendered surface pays for it.
 */
export function formatTime(ts: number, locale?: Locale): string {
  const date = new Date(ts);

  if (locale) {
    try {
      return new Intl.DateTimeFormat(intlTag(locale, 'time'), {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(date);
    } catch {
      /* a trimmed runtime without full ICU data still gets the plain form */
    }
  }

  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(
    date.getSeconds(),
  ).padStart(2, '0')}`;
}

export function formatDateTime(ts: number, locale?: Locale): string {
  if (locale) return intlDateTime(locale, ts);
  const date = new Date(ts);

  return `${date.toLocaleDateString()} ${formatTime(ts)}`;
}

/**
 * How long ago something happened, in the reader's language.
 *
 * Uses `Intl.RelativeTimeFormat` rather than a hand-rolled `"5m ago"`, because
 * German writes these differently (`vor 5 Minuten`, `vor 2 Tagen`) and the units
 * are not the same abbreviations. Falls back to the English form if the runtime
 * has no ICU data -- a trimmed Node build in a venue laptop is exactly the case
 * this guards, and a readable English timestamp beats a thrown error.
 */
export function relativeTime(ts: number, now = Date.now(), locale?: Locale): string {
  // Intl.RelativeTimeFormat counts *up into the future*, so a timestamp in the
  // past has to come out negative to read "40 minutes ago" -- passing the age
  // as a positive number made the statusbar claim the state was last updated
  // "in 40 minutes".
  const delta = Math.round((ts - now) / 1000);
  const abs = Math.abs(delta);

  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 60
      ? [delta, 'second']
      : abs < 3600
        ? [Math.round(delta / 60), 'minute']
        : abs < 86400
          ? [Math.round(delta / 3600), 'hour']
          : [Math.round(delta / 86400), 'day'];

  try {
    return new Intl.RelativeTimeFormat(intlTag(locale ?? 'en', 'date'), { numeric: 'auto' }).format(value, unit);
  } catch {
    if (delta < 5) return 'just now';

    if (delta < 60) return `${delta}s ago`;

    if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;

    if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;

    return `${Math.floor(delta / 86400)}d ago`;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);

      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();

    return ok;
  } catch {
    return false;
  }
}

export function downloadBlob(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  const body: JsonValue | null = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message = isRecord(body) && isString(body.error)
      ? body.error
      : `Request failed with status ${response.status}`;

    throw new Error(message);
  }

  // SAFETY: each call site names the response type documented for that host
  // endpoint; the backend serialises exactly these shared domain types.
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: JsonValue) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
};

export function tokenHeader(token: string | null): Record<string, string> {
  return token ? { 'x-token': token } : {};
}

/**
 * Download a host endpoint. Uses fetch rather than a plain anchor so the access
 * token can travel in a header (an admin-only endpoint must not depend on the
 * device being on loopback), and honours the filename the host suggests.
 */
export async function downloadFromHost(path: string, fallbackName: string): Promise<string> {
  const { token } = resolveAccess();
  const response = await fetch(path, { headers: tokenHeader(token) });

  if (!response.ok) {
    let message = `Download failed (${response.status})`;

    try {
      const body: JsonValue = await response.json();

      if (isRecord(body) && isString(body.error) && body.error !== '') message = body.error;
    } catch {
      /* keep the status message */
    }

    throw new Error(message);
  }

  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const name = match?.[1] ?? fallbackName;
  const text = await response.text();
  downloadBlob(text, name, response.headers.get('content-type') ?? 'text/plain;charset=utf-8');

  return name;
}

/** Cheap stable id for list keys built from screen state. */
export function keyOf(...parts: (string | number | null | undefined)[]): string {
  return parts.filter((part) => part !== null && part !== undefined).join(':');
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function parseDurationInput(value: string): number | null {
  const trimmed = value.trim();

  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 60;
  // One or two digits after the colon. A single digit means tens of seconds
  // (the phone-keypad shorthand "6:3" = 6:30); two digits are taken exactly, so
  // "5:05" can be typed digit by digit without an editor rewriting it mid-type.
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(trimmed);

  if (match) {
    const raw = match[2] ?? '';
    const seconds = raw.length === 1 ? Number(raw) * 10 : Number(raw);

    return Number(match[1]) * 60 + seconds;
  }

  return null;
}

export function formatDurationInput(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The range `match.setTimer` accepts for a whole match, in seconds. */
export const MATCH_MIN_SEC = 1;

export const MATCH_MAX_SEC = 24 * 60 * 60;

/**
 * The match duration that leaves `leftSec` for the half in progress.
 *
 * The operator is shown the time the field still has -- for a countdown that is
 * the very number on the wall clock -- so what they retype has to mean the same
 * thing it just read: the time left, not the length of the half. The part of the
 * half that has already been played is added back, because it has already been
 * played and cannot be un-played.
 *
 * The played part is added back *for every half*: the engine divides the total
 * by the number of halves, so adding it once to the total only restores half of
 * it to the clock and the board comes back short (5:00 typed with 2:38 played
 * used to read 3:41). The total is then rounded *up*, which is what makes the
 * promise hold to the second: the board prints whole seconds by truncation, so
 * a total that fell a fraction short would leave the clock reading 3:59 after
 * someone asked for 4:00. The surplus is under half a second per half and never
 * shows.
 */
export function durationForTimeLeft(leftSec: number, periodCount: number, elapsedSec: number): number {
  const halves = periodCount === 1 ? 1 : 2;
  const wanted = (Math.round(leftSec) + Math.max(0, elapsedSec)) * halves;

  return clampNumber(Math.ceil(wanted), MATCH_MIN_SEC, MATCH_MAX_SEC);
}

/** The scoring buttons a bracket offers, or null when the box is unusable. */
export function parseScoringIncrements(raw: string): number[] | null {
  const values = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(Number);

  if (
    values.length === 0 ||
    values.length > 6 ||
    new Set(values).size !== values.length ||
    values.some((value) => !Number.isInteger(value) || value === 0 || Math.abs(value) > 99)
  ) {
    return null;
  }

  return [...new Set(values)];
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();

  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
