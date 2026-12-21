/**
 * The clock arithmetic the browser and the engine share.
 *
 * `timerMs` is what every board draws, and the two helpers beside it are what
 * the operator panel's clock editor asks about the same half: how much of it has
 * been played, and how much is left. The editor's whole promise is that opening
 * the box shows the number already on the wall, so `periodLeftSec` agreeing with
 * `timerMs` is not a detail -- it is the feature, and it is the thing that broke
 * when the box was prefilled with the length of the half instead: a clock
 * reading 8:56 turned into a full 9:00 the moment it was touched.
 */
import { describe, expect, it } from 'vitest';
import type { Match, MatchState, ScoreAction, TimerState } from '../src/shared/types';
import {
  canEditClock,
  isRealMatch,
  isReopenedByCorrection,
  matchPhaseScores,
  periodElapsedSec,
  periodLeftSec,
  resultTimestamp,
  secondHalfWaiting,
  timerMs,
} from '../src/shared/matchUtils';

const NOW = 1_700_000_000_000;

function timer(over: Partial<TimerState> = {}): TimerState {
  return {
    mode: 'down',
    durationSec: 600,
    periodCount: 2,
    period: 1,
    periodDurationSec: 300,
    periodStartElapsedMs: 0,
    elapsedMs: 0,
    running: false,
    anchorAt: null,
    expired: false,
    breakEndsAt: null,
    breakRemainingMs: null,
    ...over,
  };
}

function matchWith(over: Partial<Match>): Match {
  // SAFETY: only the score fields below are read by matchPhaseScores; the rest of Match is irrelevant here.
  return {
    id: 'm1',
    scoreA: 0,
    scoreB: 0,
    halftimeScore: null,
    overtime: null,
    shootoutDecision: null,
    history: [],
    ...over,
  } as Match;
}

describe('match history phase scores', () => {
  it('starts with the final score and splits a game into its two halves', () => {
    const phases = matchPhaseScores(
      matchWith({ scoreA: 2, scoreB: 3, halftimeScore: { a: 2, b: 0 } }),
      null,
    );

    expect(phases).toEqual([
      { kind: 'final', a: 2, b: 3 },
      { kind: 'firstHalf', a: 2, b: 0 },
      { kind: 'secondHalf', a: 2, b: 3 },
    ]);
  });

  it('shows the score at the end of each phase, including extra time', () => {
    const phases = matchPhaseScores(
      matchWith({
        scoreA: 3,
        scoreB: 2,
        halftimeScore: { a: 1, b: 1 },
        overtime: { regulationA: 2, regulationB: 2, durationSec: 300 },
      }),
      null,
    );

    expect(phases).toEqual([
      { kind: 'final', a: 3, b: 2 },
      { kind: 'firstHalf', a: 1, b: 1 },
      { kind: 'secondHalf', a: 2, b: 2 },
      { kind: 'extraTime', a: 3, b: 2 },
    ]);
  });

  it('uses the score captured before shootout goals as the end of extra time', () => {
    const phases = matchPhaseScores(
      matchWith({
        scoreA: 11,
        scoreB: 12,
        halftimeScore: { a: 3, b: 3 },
        overtime: { regulationA: 5, regulationB: 5, durationSec: 300 },
        shootoutDecision: { winnerId: null, a: 8, b: 8 },
      }),
      { a: 8, b: 8 },
    );

    expect(phases).toEqual([
      { kind: 'final', a: 11, b: 12 },
      { kind: 'firstHalf', a: 3, b: 3 },
      { kind: 'secondHalf', a: 5, b: 5 },
      { kind: 'extraTime', a: 8, b: 8 },
      { kind: 'shootout', a: 11, b: 12 },
    ]);
  });

  it('uses the Verlängerung history entry when one exists', () => {
    const phases = matchPhaseScores(
      matchWith({
        scoreA: 11,
        scoreB: 12,
        halftimeScore: { a: 3, b: 3 },
        overtime: { regulationA: 5, regulationB: 5, durationSec: 300 },
        history: [
          {
            id: 'et',
            ts: 1,
            participantId: null,
            delta: 3,
            kind: 'score',
            actor: 'host',
            fieldId: '1',
            prevA: 5,
            prevB: 5,
            nextA: 8,
            nextB: 8,
            note: 'Verlängerung',
          },
        ],
      }),
      null,
    );

    expect(phases.find((phase) => phase.kind === 'extraTime')).toEqual({
      kind: 'extraTime',
      a: 8,
      b: 8,
    });
  });

  it('prints the board score after the shootout even when it matches the final', () => {
    const phases = matchPhaseScores(
      matchWith({
        scoreA: 11,
        scoreB: 12,
        halftimeScore: { a: 3, b: 3 },
        overtime: { regulationA: 5, regulationB: 5, durationSec: 300 },
        shootoutDecision: { winnerId: null, a: 11, b: 12 },
      }),
      { a: 11, b: 12 },
    );

    expect(phases).toEqual([
      { kind: 'final', a: 11, b: 12 },
      { kind: 'firstHalf', a: 3, b: 3 },
      { kind: 'secondHalf', a: 5, b: 5 },
      { kind: 'extraTime', a: 11, b: 12 },
      { kind: 'shootout', a: 11, b: 12 },
    ]);
  });

  it('shows the score on the board after a shootout, not the captured decision pair', () => {
    const decided = matchWith({ scoreA: 2, scoreB: 2, shootoutDecision: { winnerId: 'a', a: 2, b: 2 } });

    expect(matchPhaseScores(decided, { a: 2, b: 2 })).toEqual([
      { kind: 'final', a: 2, b: 2 },
      { kind: 'shootout', a: 2, b: 2 },
    ]);

    const recorded = matchWith({ scoreA: 11, scoreB: 12, shootoutDecision: { winnerId: 'a', a: 8, b: 8 } });

    expect(matchPhaseScores(recorded, { a: 8, b: 8 })).toEqual([
      { kind: 'final', a: 11, b: 12 },
      { kind: 'shootout', a: 11, b: 12 },
    ]);
  });
});

describe('timerMs', () => {
  it('counts the half down, so a paused clock shows what is left of it', () => {
    expect(timerMs(timer({ elapsedMs: 64_000 }), NOW) / 1000).toBe(236);
  });

  it('follows the anchor while the clock runs', () => {
    const running = timer({ elapsedMs: 60_000, running: true, anchorAt: NOW - 10_000 });
    expect(timerMs(running, NOW) / 1000).toBe(230);
  });

  it('counts the whole match up when the clock counts up', () => {
    // Second half: the offset of the first half is not time off this one.
    const second = timer({ mode: 'up', elapsedMs: 320_000, periodStartElapsedMs: 300_000, period: 2 });
    expect(timerMs(second, NOW) / 1000).toBe(320);
  });

  it('falls back to the match length for a timer without a half length', () => {
    const legacy = timer({ periodDurationSec: Number.NaN, durationSec: 420 });
    expect(timerMs(legacy, NOW) / 1000).toBe(210);
  });
});

describe('periodLeftSec', () => {
  it('is the number the countdown already shows', () => {
    for (const elapsed of [0, 4_000, 64_000, 299_500]) {
      const t = timer({ elapsedMs: elapsed });
      expect(periodLeftSec(t, NOW)).toBeCloseTo(timerMs(t, NOW) / 1000, 6);
    }
  });

  it('is the time the half still has to run when the clock counts up', () => {
    // A count-up board has already spent 20s of a 300s half; 280 is left to run.
    const up = timer({ mode: 'up', elapsedMs: 20_000 });
    expect(periodLeftSec(up, NOW)).toBe(280);
    expect(timerMs(up, NOW) / 1000).toBe(20);
  });

  it('starts the next half from the full length again', () => {
    const second = timer({ period: 2, elapsedMs: 300_000, periodStartElapsedMs: 300_000 });
    expect(periodLeftSec(second, NOW)).toBe(300);
  });

  it('never goes negative when a half has overrun', () => {
    expect(periodLeftSec(timer({ elapsedMs: 400_000 }), NOW)).toBe(0);
  });
});

describe('periodElapsedSec', () => {
  it('is the same number whichever way the clock counts', () => {
    const down = timer({ elapsedMs: 64_000 });
    const up = timer({ mode: 'up', elapsedMs: 64_000 });
    expect(periodElapsedSec(down, NOW)).toBe(64);
    expect(periodElapsedSec(up, NOW)).toBe(64);
  });

  it('counts only this half once the second one starts', () => {
    const second = timer({ period: 2, elapsedMs: 320_000, periodStartElapsedMs: 300_000 });
    expect(periodElapsedSec(second, NOW)).toBe(20);
  });
});

describe('canEditClock', () => {
  function match(state: MatchState, clock: TimerState): Match {
    // SAFETY: the helper only reads these two fields; the rest is irrelevant.
    return { state, timer: clock } as Match;
  }

  it('edits a half only while its clock is stopped', () => {
    expect(canEditClock(match('RUNNING', timer({ running: true, anchorAt: NOW })))).toBe(false);
    expect(canEditClock(match('PAUSED', timer()))).toBe(true);
    expect(canEditClock(match('READY', timer()))).toBe(true);
  });

  it('edits the break only while it is held', () => {
    expect(canEditClock(match('HALFTIME', timer({ breakEndsAt: NOW + 120_000 })))).toBe(false);
    expect(canEditClock(match('HALFTIME', timer({ breakRemainingMs: 45_000 })))).toBe(true);
  });

  it('treats a break without a clock as stopped', () => {
    expect(canEditClock(match('HALFTIME', timer()))).toBe(true);
  });
});

describe('isRealMatch', () => {
  function match(over: Partial<Match>): Match {
    // SAFETY: only the fields isRealMatch reads are supplied; the rest of Match is irrelevant here.
    return {
      state: 'READY',
      slotA: { kind: 'participant', participantId: 'a' },
      slotB: { kind: 'participant', participantId: 'b' },
      participantAId: 'a',
      participantBId: 'b',
      scoreA: 0,
      scoreB: 0,
      history: [],
      ...over,
    } as Match;
  }

  it('keeps a finished 0:0 game with no score actions', () => {
    expect(isRealMatch(match({ state: 'FINISHED', winnerId: 'a', finishedAt: NOW }))).toBe(true);
    expect(isRealMatch(match({ state: 'FINISHED', winnerId: null, finishedAt: NOW }))).toBe(true);
  });

  it('still skips unplayed fixtures, byes and walkovers', () => {
    expect(isRealMatch(match({}))).toBe(false);
    expect(isRealMatch(match({ state: 'FINISHED', slotB: { kind: 'bye' }, participantBId: null }))).toBe(false);
    expect(isRealMatch(match({ state: 'FINISHED', participantBId: null, winnerId: 'a' }))).toBe(false);
    expect(isRealMatch(match({ state: 'CANCELLED' }))).toBe(false);
  });
});

describe('a corrected result', () => {
  function match(state: MatchState, history: Partial<ScoreAction>[] = [], finishedAt: number | null = NOW): Match {
    // SAFETY: the helpers under test only read these three fields; the rest of
    // a real Match is irrelevant to them.
    return { state, history, finishedAt } as Match;
  }

  const correction: Partial<ScoreAction> = { kind: 'correct', ts: NOW - 5_000 };

  it('stays in the results while the host confirms the new score', () => {
    const reopened = match('READY', [correction], null);

    expect(isReopenedByCorrection(reopened)).toBe(true);
    // The correction timestamp keeps it in its place in the history list.
    expect(resultTimestamp(reopened)).toBe(NOW - 5_000);
  });

  it('does not claim a game that is still in play', () => {
    expect(isReopenedByCorrection(match('RUNNING', [correction], null))).toBe(false);
    expect(isReopenedByCorrection(match('READY', [], null))).toBe(false);
  });

  it('keeps a finished match on its finish time', () => {
    expect(isReopenedByCorrection(match('FINISHED', [correction]))).toBe(false);
    expect(resultTimestamp(match('FINISHED', [correction]))).toBe(NOW);
  });
});

describe('a second half that waits for its start', () => {
  it('is true only while paused before the second half clock ran', () => {
    const base = { ...matchWith({ state: 'PAUSED' }), timer: timer({ period: 2, periodStartElapsedMs: 300_000, elapsedMs: 300_000 }) };

    expect(secondHalfWaiting(base)).toBe(true);
    // Once the half ran and was paused again, elapsed moved past the start.
    expect(
      secondHalfWaiting({ ...base, timer: timer({ period: 2, periodStartElapsedMs: 300_000, elapsedMs: 320_000 }) }),
    ).toBe(false);
    expect(secondHalfWaiting({ ...base, state: 'RUNNING' })).toBe(false);
    expect(
      secondHalfWaiting({ ...base, timer: timer({ period: 1, periodStartElapsedMs: 0, elapsedMs: 0 }) }),
    ).toBe(false);
  });
});
