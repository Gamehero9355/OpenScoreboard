/**
 * The half-end horn on the field operator's phone.
 *
 * The file itself is host-owned: it lives in `sounds/` beside the app and is
 * served by the backend at `/sounds/horn.mp3`, so a venue can swap the horn for
 * their own clip without touching the build. A missing file or a browser that
 * refuses autoplay is silent — the clock and the score are the primary signal.
 */
const HORN_URL = '/sounds/horn.mp3';

const DEDUPE_MS = 2000;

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
