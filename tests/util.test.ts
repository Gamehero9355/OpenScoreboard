/**
 * Relative time -- the ages the host reads at a glance -- and the small
 * formatting helpers the operator screens type into.
 *
 * `Intl.RelativeTimeFormat` counts *up into the future*, so a timestamp in the
 * past has to reach it as a negative value. The sign used to be the wrong way
 * round and every age in the app read as an upcoming one: the host statusbar
 * claimed the state was "updated in 40 minutes" when it had been updated 40
 * minutes ago, the settings diagnostics showed the same for the last message,
 * and the home page greeted the operator with a last update somewhere in the
 * future. These tests pin the direction in both languages.
 */
import { describe, expect, it } from 'vitest';
import {
  durationForTimeLeft,
  MATCH_MAX_SEC,
  MATCH_MIN_SEC,
  parseDurationInput,
  relativeTime,
} from '../src/frontend/lib/util';

const NOW = 1_700_000_000_000;

describe('relativeTime', () => {
  it('reads a past timestamp as an age, not as an upcoming one', () => {
    expect(relativeTime(NOW - 20_000, NOW)).toBe('20 seconds ago');
    expect(relativeTime(NOW - 5 * 60_000, NOW)).toBe('5 minutes ago');
    expect(relativeTime(NOW - 2 * 3_600_000, NOW)).toBe('2 hours ago');
    expect(relativeTime(NOW - 3 * 86_400_000, NOW)).toBe('3 days ago');
  });

  it('reads a future timestamp as upcoming', () => {
    expect(relativeTime(NOW + 10 * 60_000, NOW)).toBe('in 10 minutes');
  });

  it('speaks German when the locale says so', () => {
    const german = relativeTime(NOW - 5 * 60_000, NOW, 'de');
    expect(german).toContain('Minute');
    expect(german).toContain('vor');
  });
});

/**
 * The clock editor on the operator panel.
 *
 * The operator is shown the time the field still has and types that number back,
 * so the function has to read it the same way: the typed time left, not the
 * length of the half. Getting that backwards is the bug that made the box jump
 * from 8:56 to a full 9:00 the moment it was opened -- and the elapsed part of
 * the half has to come back into the total, because it has already been played
 * and cannot be un-played.
 */
describe('durationForTimeLeft', () => {
  it('reads the typed number as the time left, not as the half length', () => {
    // Four minutes left on a two-half match: eight minutes of match, so the
    // clock counts down to 4:00 exactly as typed.
    expect(durationForTimeLeft(240, 2, 0)).toBe(480);
    expect(durationForTimeLeft(240, 1, 0)).toBe(240);
  });

  it('keeps the part of the half that has already run, in every half', () => {
    // 4:00 left with 35 seconds played in this half is a 9:10 match: the engine
    // halves the total, so 35 seconds have to be restored to each half.
    expect(durationForTimeLeft(240, 2, 35)).toBe(550);
    expect(durationForTimeLeft(240, 1, 35)).toBe(275);
  });

  it('lands on the number the operator typed even deep into a half', () => {
    // The reported bug: pausing after 2:38 and typing 5:00 used to read 3:41,
    // and 4:00 used to read 2:41, because only half of the played time came back.
    const played = 158;

    for (const left of [300, 240]) {
      const total = durationForTimeLeft(left, 2, played);
      const half = total / 2;

      expect(half - played, `${left} seconds left`).toBe(left);
    }
  });

  it('never produces a number the command would refuse', () => {
    expect(durationForTimeLeft(99 * 60 * 60, 2, 0)).toBeLessThanOrEqual(MATCH_MAX_SEC);
    expect(durationForTimeLeft(99 * 60 * 60, 1, 0)).toBeLessThanOrEqual(MATCH_MAX_SEC);
    expect(durationForTimeLeft(0, 2, 0)).toBeGreaterThanOrEqual(MATCH_MIN_SEC);
    expect(durationForTimeLeft(0, 2, 0)).toBe(1);
  });

  it('rounds to whole seconds -- the box only has seconds', () => {
    expect(durationForTimeLeft(240.6, 1, 0)).toBe(241);
  });

  it('rounds up, so the board lands on the second that was typed', () => {
    // 39 ms of the half already played: the match has to be a shade longer than
    // 8:00, or the clock truncates to 3:59 after someone asked for 4:00.
    expect(durationForTimeLeft(240, 2, 0.039)).toBe(481);
    expect(durationForTimeLeft(240, 2, 0)).toBe(480);
  });
});

describe('parseDurationInput', () => {
  it('reads plain minutes and padded mm:ss', () => {
    expect(parseDurationInput('6')).toBe(360);
    expect(parseDurationInput('6:30')).toBe(390);
    expect(parseDurationInput(' 5:00 ')).toBe(300);
  });

  it('lets the seconds be typed digit by digit', () => {
    // The editor used to append a zero on the first digit, so "5:05" became
    // "5:005" and was refused -- the seconds could not be entered at all.
    expect(parseDurationInput('5:0')).toBe(300);
    expect(parseDurationInput('5:05')).toBe(305);
    expect(parseDurationInput('4:12')).toBe(252);
    // The phone shorthand stays: one digit means tens of seconds.
    expect(parseDurationInput('6:3')).toBe(390);
  });

  it('refuses text it cannot read', () => {
    expect(parseDurationInput('')).toBeNull();
    expect(parseDurationInput('5:')).toBeNull();
    expect(parseDurationInput('five')).toBeNull();
    expect(parseDurationInput('5:005')).toBeNull();
  });
});
