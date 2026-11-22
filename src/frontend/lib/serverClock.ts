/**
 * Server clock offset.
 *
 * Timers are anchors: the server writes `anchorAt` and `breakEndsAt` from its
 * own `Date.now()`, and every browser adds `Date.now() - anchorAt` locally so a
 * hall of screens costs one message rather than a hundred. That only works if
 * both clocks agree. A tablet whose clock is four minutes ahead of the host PC
 * starts the second half showing 1:00 instead of 5:00 -- the "random time left"
 * report. The wire already carries `serverTime`; this module turns it into a
 * correction and gives the clock hooks a single `serverNow()` to interpolate with.
 *
 * Samples are `serverTime - browserNow` at the moment a message arrives. Network
 * delay makes each sample a little too small, so the estimate is the largest of
 * the recent samples: the least-delayed reply is the closest to the true offset.
 * A short window also lets a corrected device clock settle without a reload.
 */
const SAMPLE_WINDOW = 8;

const samples: number[] = [];

let offset = 0;

/** Record one authenticated server timestamp. Call on hello, pong, timer and delta. */
export function observeServerTime(serverTime: number): void {
  if (!Number.isFinite(serverTime)) return;
  const sample = serverTime - Date.now();

  samples.push(sample);

  if (samples.length > SAMPLE_WINDOW) samples.shift();
  offset = Math.max(...samples);
}

/** Local `Date.now()` shifted onto the server's clock. */
export function serverNow(): number {
  return Date.now() + offset;
}

/** The current correction, in milliseconds. Exposed for diagnostics and tests. */
export function serverClockOffset(): number {
  return offset;
}

/** Forget every sample (reconnect, or a test that drives a fresh device). */
export function resetServerClock(): void {
  samples.length = 0;
  offset = 0;
}
