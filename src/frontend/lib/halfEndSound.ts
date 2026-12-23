/**
 * The half-end horn on the field operator's phone.
 *
 * The file itself is host-owned: it lives in `sounds/` beside the app and is
 * served by the backend at `/sounds/horn.mp3`, so a venue can swap the horn for
 * their own clip without touching the build. A missing file or a browser that
 * refuses autoplay is silent — the clock and the score are the primary signal.
 */
import type { AppEvent, FieldId, Match, TournamentState } from '../../shared/types';
import { isNumber } from '../../shared/types';
import { stateForField, timerMs } from '../../shared/matchUtils';

const HORN_URL = '/sounds/horn.mp3';

const DEDUPE_MS = 2000;

/**
 * The dedupe key for one half-end event.
 *
 * `MATCH_HALFTIME` is always the end of the first half. A time-up event belongs
 * to the period stored on the event, or -- for older events -- the period of
 * the match in the field's own run. Looking in the field's run matters: a field
 * can play a parked tournament whose matches are not in the live match map.
 */
export function halfEndSoundKey(
  event: Pick<AppEvent, 'type' | 'matchId' | 'text' | 'data'>,
  state: TournamentState,
  fieldId: FieldId,
  timer?: Pick<Match['timer'], 'period' | 'anchorAt'>,
): string | null {
  const matchId = event.matchId;

  if (!matchId) return null;

  // The event carries the run anchor because the engine stops the timer before
  // it logs the event, so the live timer no longer has one.
  const recordedAnchor = event.data?.anchorAt;

  if (event.type === 'MATCH_HALFTIME') {
    const anchor = isNumber(recordedAnchor) ? recordedAnchor : timer?.anchorAt;

    return anchor === undefined || anchor === null ? `${matchId}:half1` : `${matchId}:half1:run${anchor}`;
  }

  if (event.type !== 'TIMER_UPDATED' || event.text?.key !== 'event.matchTimeUp') return null;

  const recorded = event.data?.period;
  const live = timer ?? stateForField(state, fieldId).matches[matchId]?.timer;
  const period = isNumber(recorded) ? recorded : (live?.period ?? 1);
  const anchor = isNumber(recordedAnchor) ? recordedAnchor : live?.anchorAt;

  return `${matchId}:half${period}:run${anchor ?? 'none'}`;
}

/** The local horn key: one per half and clock run, so a retyped time rings again. */
export function halfEndRunKey(matchId: string, period: number, anchorAt: number | null): string {
  return `${matchId}:half${period}:run${anchorAt ?? 'none'}`;
}

/**
 * Remembers which half ends have already rung. A new clock run gets a new key,
 * so the next 00:00 rings again; the same run rings only once.
 */
export function createHalfEndDedupe() {
  const played = new Set<string>();

  return {
    /** True when this key was not seen before; marks it as played. */
    claim(key: string): boolean {
      if (played.has(key)) return false;
      played.add(key);

      return true;
    },
    /** Forget an earlier ring of a half, e.g. after the timer was reset. */
    clear(matchId: string, period?: number) {
      const prefix = period !== undefined ? `${matchId}:half${period}` : `${matchId}:half`;

      for (const key of [...played]) {
        if (!key.startsWith(`${prefix}:`) && key !== prefix) continue;
        played.delete(key);
      }
    },
    has(key: string): boolean {
      return played.has(key);
    },
    /** True when any clock run of this half has already rung. */
    hasHalf(matchId: string, period: number): boolean {
      const prefix = `${matchId}:half${period}`;

      for (const key of played) {
        if (key === prefix || key.startsWith(`${prefix}:`)) return true;
      }

      return false;
    },
  };
}

/**
 * Claim one half-end event and return the key to play, or null when this
 * whistle already sounded.
 *
 * An event with no run anchor (an older record, or a halftime after the clock
 * already stopped) describes the half whose horn already rang at 00:00. The
 * same half is not sounded a second time.
 */
export function claimHalfEndSound(
  event: Pick<AppEvent, 'type' | 'matchId' | 'text' | 'data'>,
  state: TournamentState,
  fieldId: FieldId,
  played: ReturnType<typeof createHalfEndDedupe>,
  timer?: Pick<Match['timer'], 'period' | 'anchorAt'>,
): string | null {
  const key = halfEndSoundKey(event, state, fieldId, timer);

  if (!key || !event.matchId) return null;

  const anchorless = key === `${event.matchId}:half1` || key.endsWith(':runnone');

  if (anchorless) {
    const periodMatch = /:half(\d+)/.exec(key);
    const period = periodMatch ? Number(periodMatch[1]) : 1;

    if (played.hasHalf(event.matchId, period)) return null;
  }

  return played.claim(key) ? key : null;
}

/**
 * How long until the running half's clock reaches zero, in milliseconds.
 *
 * Null when there is nothing to wait for: the timer is not running, counts
 * up (it never reaches a limit on its own), or has already run out. The
 * operator page uses this to ring the horn from the local anchor at the exact
 * moment the clock hits 00:00, instead of waiting for the server's half-second
 * sweep and the WebSocket round trip (which arrived up to a second late).
 */
export function halfEndDueInMs(match: Match | null | undefined, now: number): number | null {
  const timer = match?.timer;

  if (!timer || !timer.running || timer.mode !== 'down' || timer.expired) return null;

  const remaining = timerMs(timer, now);

  return Number.isFinite(remaining) ? Math.max(0, remaining) : null;
}

let lastKey = '';

let lastAt = 0;

/** One element reused for every horn, so the clip is decoded before it plays. */
let hornClip: HTMLAudioElement | null = null;

function hornAudio(): HTMLAudioElement {
  if (!hornClip) {
    hornClip = new Audio(HORN_URL);
    hornClip.preload = 'auto';
    hornClip.volume = 0.9;
  }

  return hornClip;
}

/** Several paths can notice the same half end; only one horn is wanted. */
export function playHalfEndSound(key = 'half'): void {
  const now = Date.now();

  if (key === lastKey && now - lastAt < DEDUPE_MS) return;
  lastKey = key;
  lastAt = now;

  try {
    const audio = hornAudio();

    audio.pause();
    audio.currentTime = 0;
    audio.volume = 0.9;
    void audio.play().catch(() => undefined);
  } catch {
    // No audio in this browser (or audio is disabled): never break scoring.
  }
}

/**
 * Unlock audio with the first tap on the operator page. Browsers refuse sound
 * from a plain effect until the document has been interacted with; playing an
 * inaudible clip inside the real click handler gives later horns permission.
 */
export function primeHalfEndSound(): void {
  try {
    const silent = hornAudio();

    silent.volume = 0;
    silent.currentTime = 0;
    void silent
      .play()
      .then(() => {
        silent.pause();
        silent.currentTime = 0;
      })
      .catch(() => undefined)
      .finally(() => {
        silent.volume = 0.9;
      });
  } catch {
    // No audio support: the visual cue still works.
  }
}
