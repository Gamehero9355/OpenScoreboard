/**
 * The hall's clocks are anchors: the server stamps them from its own clock and
 * each browser interpolates with its own. A tablet that is minutes ahead of the
 * host PC used to start the second half showing a random, short remaining time.
 * These tests pin the offset that corrects that interpolation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  observeServerTime,
  resetServerClock,
  serverClockOffset,
  serverNow,
} from '../src/frontend/lib/serverClock';

describe('server clock offset', () => {
  beforeEach(() => {
    resetServerClock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts at zero before the first sample', () => {
    expect(serverClockOffset()).toBe(0);
    expect(serverNow()).toBe(Date.now());
  });

  it('shifts a lagging device onto the host clock', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    // The device is 2:48 behind the host. Without the correction a fresh
    // second-half anchor would read 2:12 instead of 5:00.
    observeServerTime(1_168_000);
    expect(serverClockOffset()).toBe(168_000);

    now.mockReturnValue(1_010_000);
    expect(serverNow()).toBe(1_178_000);
  });

  it('keeps the least-delayed sample when replies arrive at different speeds', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    observeServerTime(1_100_000);
    observeServerTime(1_050_000);

    expect(serverClockOffset()).toBe(100_000);
  });

  it('ignores a timestamp it cannot use', () => {
    observeServerTime(Number.NaN);

    expect(serverClockOffset()).toBe(0);
  });
});
