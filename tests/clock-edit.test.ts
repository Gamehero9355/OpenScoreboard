/**
 * The break clock only accepts values the break command can actually apply.
 * An invalid entry used to close the editor as if it had been saved.
 */
import { describe, expect, it } from 'vitest';
import { clockEditIssue } from '../src/frontend/components/scoreboard';

describe('clock edit input', () => {
  it('accepts a well-formed break time inside the clock range', () => {
    expect(clockEditIssue('0:00', true)).toBeNull();
    expect(clockEditIssue('0:05', true)).toBeNull();
    expect(clockEditIssue('0:10', true)).toBeNull();
    expect(clockEditIssue('1:30', true)).toBeNull();
    expect(clockEditIssue('01:59', true)).toBeNull();
    expect(clockEditIssue('1:00', false)).toBeNull();
  });

  it('flags unparseable text and break times outside the range', () => {
    expect(clockEditIssue('', true)).toBe('empty');
    expect(clockEditIssue('abc', true)).toBe('empty');
    expect(clockEditIssue('1.30', true)).toBe('empty');
    // A bare number is minutes, so 90 means 90 minutes -- beyond the break's one-hour cap.
    expect(clockEditIssue('90', true)).toBe('range');
    expect(clockEditIssue('1:00:00', true)).toBe('empty');
    // The cap belongs to the break; a half's time left has its own rules.
    expect(clockEditIssue('90', false)).toBeNull();
  });
});
