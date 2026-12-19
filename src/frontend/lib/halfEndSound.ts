/**
 * The half-end horn on the field operator's phone.
 *
 * The file itself is host-owned: it lives in `sounds/` beside the app and is
 * served by the backend at `/sounds/horn.mp3`, so a venue can swap the horn for
 * their own clip without touching the build. A missing file or a browser that
 * refuses autoplay is silent — the clock and the score are the primary signal.
 */
import type { AppEvent, FieldId, TournamentState } from '../../shared/types';
import { isNumber } from '../../shared/types';
import { stateForField } from '../../shared/matchUtils';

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
): string | null {
  const matchId = event.matchId;

  if (!matchId) return null;

  if (event.type === 'MATCH_HALFTIME') return `${matchId}:half1`;

  if (event.type !== 'TIMER_UPDATED' || event.text?.key !== 'event.matchTimeUp') return null;

  const recorded = event.data?.period;
  const match = stateForField(state, fieldId).matches[matchId];
  const period = isNumber(recorded) ? recorded : (match?.timer.period ?? 1);

  return `${matchId}:half${period}`;
}

let lastKey = '';

let lastAt = 0;

/** Several paths can notice the same half end; only one horn is wanted. */
export function playHalfEndSound(key = 'half'): void {
  const now = Date.now();

  if (key === lastKey && now - lastAt < DEDUPE_MS) return;
  lastKey = key;
  lastAt = now;

  try {
    const audio = new Audio(HORN_URL);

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
    const silent = new Audio(HORN_URL);

    silent.volume = 0;
    void silent.play().catch(() => undefined);
  } catch {
    // No audio support: the visual cue still works.
  }
}
