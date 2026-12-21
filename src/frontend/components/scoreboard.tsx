/**
 * The scoreboard itself. One component family, three sizes: the host dashboard,
 * the operator's phone and the projector. Rendering the same markup everywhere
 * keeps the numbers identical on every screen.
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { FieldId, Match, TournamentState } from '../../shared/types';
import { MAX_BREAK_DURATION_SEC, MIN_BREAK_DURATION_SEC } from '../../shared/types';
import {
  canChangeSides,
  canEditClock,
  fieldDisplayName,
  isRealMatch,
  logoOf,
  nameOf,
  periodElapsedSec,
  periodLeftSec,
  secondHalfWaiting,
  teamOf,
  timerMs,
  waitingReason,
} from '../../shared/matchUtils';
import { useBreakRemaining, useMatchClock } from '../lib/hooks';
import { live } from '../lib/live';
import { asTranslate, useI18n } from '../lib/useI18n';
import { cx, durationForTimeLeft, formatClock, formatDurationInput, parseDurationInput } from '../lib/util';
import { Badge, MatchStateBadge } from './primitives';
import { IconSwap } from './icons';
import { TeamCrest } from './TeamCrest';

export interface ScoreSide {
  /** Canonical side the points are recorded against on the server. */
  side: 'A' | 'B';
  participantId: string | null;
  name: string;
  team: string | null;
  /** Crest file name from the host's logos folder, or null for the default. */
  logo: string | null;
  points: number;
}

export function sidesOf(state: TournamentState, match: Match): [ScoreSide, ScoreSide] {
  const a: ScoreSide = {
    side: 'A',
    participantId: match.participantAId,
    name: nameOf(state, match.participantAId),
    team: teamOf(state, match.participantAId),
    logo: logoOf(state, match.participantAId),
    points: match.scoreA,
  };

  const b: ScoreSide = {
    side: 'B',
    participantId: match.participantBId,
    name: nameOf(state, match.participantBId),
    team: teamOf(state, match.participantBId),
    logo: logoOf(state, match.participantBId),
    points: match.scoreB,
  };

  // Changing ends moves the teams, not their points. Every consumer must use
  // this order for what it shows AND `side` for which team a button scores for,
  // or the name on the left and the buttons underneath it belong to different
  // teams after a swap.
  return match.sidesSwapped === true ? [b, a] : [a, b];
}

export function leaderOf(match: Match): 'A' | 'B' | null {
  if (match.state === 'FINISHED' && match.winnerId) {
    return match.winnerId === match.participantAId ? 'A' : 'B';
  }

  if (match.scoreA > match.scoreB) return 'A';

  if (match.scoreB > match.scoreA) return 'B';

  return null;
}

export function MatchClock({
  match,
  className,
  label,
  format = formatClock,
}: {
  match: Match;
  className?: string;
  label?: string;
  format?: (ms: number) => string;
}) {
  const { ms, over, atBreak } = useMatchClock(match);
  const { t } = useI18n();

  return (
    <span className={cx('row g2', className)}>
      {label ? <span className="disp-clock__label">{label}</span> : null}
      <span
        className={cx(
          'tnum',
          over && 'disp-clock__value--over',
          (match.state === 'PAUSED' || match.state === 'HALFTIME') && 'disp-clock__value--paused',
        )}
        title={t(atBreak ? 'break.label' : match.timer.mode === 'down' ? 'clock.down' : 'clock.up')}
      >
        {format(ms)}
      </span>
    </span>
  );
}

/**
 * What the clock is currently measuring: first half, second half, the break,
 * or the Verlängerung. Shown above the time so a hall does not have to work it
 * out from the state badge or the remaining seconds. A paused half says that
 * the time is stopped (Timestopp / Zeitstopp) in the same amber as the clock.
 */
export function ClockPhaseLabel({ match }: { match: Match }) {
  const { t } = useI18n();
  const { atBreak } = useMatchClock(match);
  const extra = Boolean(match.overtime);

  if (match.state === 'FINISHED') return null;

  if (match.state === 'PAUSED') {
    return (
      <span className="clock-phase clock-phase--paused">
        {t(secondHalfWaiting(match) ? 'clock.secondHalf' : 'action.resume')}
      </span>
    );
  }

  const label = atBreak
    ? t('break.label')
    : extra
      ? t('clock.extraTime')
      : match.timer.periodCount === 2 && match.timer.period === 2
        ? t('clock.secondHalf')
        : t('clock.firstHalf');

  return (
    <span className={cx('clock-phase', atBreak && 'clock-phase--break', extra && 'clock-phase--extra')}>
      {label}
    </span>
  );
}

/** Compact score block for the host dashboard and the operator screen. */
export function ScoreBlock({
  state,
  match,
  size = 'md',
  showClock = true,
  onEditDuration,
  onEditBreak,
}: {
  state: TournamentState;
  match: Match;
  size?: 'sm' | 'md';
  showClock?: boolean;
  /** When given, a stopped clock becomes a button that opens the length editor. */
  onEditDuration?: (durationSec: number) => void;
  /** At halftime the clock shows the break, so editing it sets the break time. */
  onEditBreak?: (remainingSec: number) => void;
}) {
  const [a, b] = sidesOf(state, match);
  const leader = leaderOf(match);
  const { t } = useI18n();

  const editable =
    canEditClock(match) &&
    (match.state === 'HALFTIME' ? onEditBreak !== undefined : onEditDuration !== undefined);

  return (
    <div className={cx('score', size === 'sm' && 'score--sm')}>
      <div className={cx('score__side', 'score__side--a', leader === a.side && 'score__side--leading')}>
        <span className="score__identity">
          <span className="score__name">{a.name}</span>
          <TeamCrest logo={a.logo} size="lg" />
          {a.team ? <span className="score__team">{a.team}</span> : null}
        </span>
        <span className="score__points tnum">{a.points}</span>
      </div>
      <div className="score__mid">
        {showClock ? <ClockPhaseLabel match={match} /> : null}
        {showClock ? (
          editable ? (
            <EditableClock match={match} onEditDuration={onEditDuration} onEditBreak={onEditBreak} />
          ) : (
            <MatchClock match={match} className="score__clock" />
          )
        ) : (
          <span className="score__sep">vs</span>
        )}
        {canChangeSides(match) ? (
          <button
            type="button"
            className="score__swap"
            title={t('score.swapSides')}
            aria-label={t('score.swapSides')}
            onClick={() =>
              void live.command('match.swapSides', {
                matchId: match.id,
                fieldId: match.fieldId ?? undefined,
              })
            }
          >
            <IconSwap size={14} />
          </button>
        ) : null}
      </div>
      <div className={cx('score__side', 'score__side--b', leader === b.side && 'score__side--leading')}>
        <span className="score__identity">
          <span className="score__name">{b.name}</span>
          <TeamCrest logo={b.logo} size="lg" />
          {b.team ? <span className="score__team">{b.team}</span> : null}
        </span>
        <span className="score__points tnum">{b.points}</span>
      </div>
    </div>
  );
}

/** What is wrong with a typed clock value, before a command is sent. */
export function clockEditIssue(draft: string, atBreak: boolean): 'empty' | 'range' | null {
  const typed = parseDurationInput(draft);

  if (typed === null) return 'empty';

  if (atBreak && (typed < MIN_BREAK_DURATION_SEC || typed > MAX_BREAK_DURATION_SEC)) return 'range';

  return null;
}

/**
 * The field card's clock when the timer is stopped: tap the number to type a
 * new time. Outside the break that is the time left in the half; at halftime it
 * is the time left on the break clock, which is the number the card shows. Both
 * editors open on the time the board shows, so the typed number and the clock
 * agree to the second.
 */
function EditableClock({
  match,
  onEditDuration,
  onEditBreak,
}: {
  match: Match;
  onEditDuration?: (durationSec: number) => void;
  onEditBreak?: (remainingSec: number) => void;
}) {
  const { t } = useI18n();
  const timer = match.timer;
  const atBreak = match.state === 'HALFTIME';
  const breakMs = useBreakRemaining(match);
  const halves = timer.periodCount === 1 ? 1 : 2;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const openedRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setEditing(false);
  }, [match.id, timer.running]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const open = () => {
    const left = atBreak
      ? Math.floor((breakMs ?? 0) / 1000)
      : Math.floor(periodLeftSec(timer, Date.now()));

    openedRef.current = left;
    setDraft(formatDurationInput(left));
    setInvalid(false);
    setEditing(true);
  };

  const close = (commit: boolean) => {
    if (!editing) return;
    const typed = parseDurationInput(draft);
    // A break outside the clock's range would be refused by the server. Keep
    // the box open and say so instead of closing as if the edit had landed.
    const issue = clockEditIssue(draft, atBreak);

    if (commit && issue) {
      setInvalid(true);

      return;
    }

    setEditing(false);

    if (!commit || typed === null || typed === openedRef.current) return;

    if (atBreak) {
      onEditBreak?.(typed);

      return;
    }

    if (onEditDuration) {
      onEditDuration(durationForTimeLeft(typed, halves, periodElapsedSec(timer, Date.now())));
    }
  };

  if (editing) {
    return (
      <div className="stack g1">
        <input
          ref={inputRef}
          className={cx('input', 'input--sm', 'score__clock-input', invalid && 'input--invalid')}
          value={draft}
          size={5}
          inputMode="numeric"
          autoComplete="off"
          aria-label={t('op.editClock')}
          aria-invalid={invalid || undefined}
          onChange={(event) => {
            const value = event.target.value;

            setDraft(value);

            if (!clockEditIssue(value, atBreak)) setInvalid(false);
          }}
          onBlur={() => close(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              close(true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              close(false);
            }
          }}
        />
        <span className={cx('clock-edit-hint', invalid && 'clock-edit-hint--invalid')}>
          {t(invalid && clockEditIssue(draft, atBreak) === 'range' ? 'setup.err.breakDuration' : 'op.editClockHint')}
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="score__clock score__clock--editable"
      onClick={open}
      title={t('op.editClock')}
      aria-label={`${t('op.editClock')} — ${formatClock(atBreak ? (breakMs ?? 0) : timerMs(timer, Date.now()))}`}
    >
      <MatchClock match={match} />
    </button>
  );
}

/** Which of the seven segments (a-g) each character lights up. */
const digitSegments = new Map<string, string>([
  ['0', 'abcdef'],
  ['1', 'bc'],
  ['2', 'abdeg'],
  ['3', 'abcdg'],
  ['4', 'bcfg'],
  ['5', 'acdfg'],
  ['6', 'acdefg'],
  ['7', 'abc'],
  ['8', 'abcdefg'],
  ['9', 'abcdfg'],
  ['-', 'g'],
]);

const segmentNames = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;

/**
 * The seven-segment readout the score boards draw their numbers with. Exported
 * for the clock screen's digital dress, which is the same counter showing the
 * wall time.
 */
export function DigitalReadout({
  value,
  label,
  className,
  animate = false,
}: {
  value: string;
  label: string;
  className?: string;
  animate?: boolean;
}) {
  return (
    <span className={cx('digital', className)}>
      <span className="sr-only">{label}</span>
      <span
        key={value}
        aria-hidden="true"
        className={cx('digital__glyphs', animate && 'digital__glyphs--changed')}
      >
        {Array.from(value).map((character, index) =>
          character === ':' ? (
            <span className="digital__colon" key={`${character}-${index}`}>
              <span />
              <span />
            </span>
          ) : (
            <span
              className={cx('digital__digit', character === '1' && 'digital__digit--one')}
              key={`${character}-${index}`}
            >
              {segmentNames.map((segment) => (
                <span
                  key={segment}
                  className={cx(
                    'digital__segment',
                    `digital__segment--${segment}`,
                    digitSegments.get(character)?.includes(segment) && 'digital__segment--on',
                  )}
                />
              ))}
            </span>
          ),
        )}
      </span>
    </span>
  );
}

type ArenaScoreStyle = CSSProperties & { '--arena-score-fit': string };

/**
 * The width cap for the score line, as a share of the arena's content width.
 *
 * The two readouts and the colon are sized in em from the seven-segment
 * geometry: each digit takes 0.58em plus a 0.12em gap, the colon 0.28em plus
 * its margins, and the line's two gaps 0.24em. Limiting the whole line to 36%
 * of the board keeps a score with any number of digits clear of the crests:
 * each crest sits on the quarter line above its team name, so half the score
 * plus half the crest must fit inside a quarter of the board.
 */
function arenaScoreStyle(a: number, b: number): ArenaScoreStyle {
  const digits = String(a).length + String(b).length;
  const widthEm = digits * 0.7 + 0.33;

  return { '--arena-score-fit': `${(36 / widthEm).toFixed(2)}cqw` };
}

function DisplayCrest({ side, logo }: { side: 'A' | 'B'; logo: string | null }) {
  return (
    <div className={cx('arena__crest', `arena__crest--${side.toLowerCase()}`)}>
      <TeamCrest logo={logo} size="xl" />
    </div>
  );
}

function DisplayTeamName({ side, data }: { side: 'A' | 'B'; data: ScoreSide }) {
  return (
    <div className={cx('arena__identity', `arena__identity--${side.toLowerCase()}`)}>
      <span className="arena__name">{data.name}</span>
      {data.team ? <span className="arena__team-name">{data.team}</span> : null}
    </div>
  );
}

function DisplayClock({ match }: { match: Match }) {
  const { ms, over } = useMatchClock(match);
  const { t } = useI18n();
  const value = formatClock(ms);

  return (
    <DigitalReadout
      className={cx(
        'arena__clock',
        'digital--clock',
        over && 'disp-clock__value--over',
        (match.state === 'PAUSED' || match.state === 'HALFTIME') && 'disp-clock__value--paused',
      )}
      value={value}
      label={`${t(match.timer.mode === 'down' ? 'clock.down' : 'clock.up')}: ${value}`}
    />
  );
}

export function DisplayArena({ state, match }: { state: TournamentState; match: Match }) {
  const [a, b] = sidesOf(state, match);
  const { t } = useI18n();

  return (
    <div className="arena">
      {/* Clock centred across the top, with the half or break in the top-right corner. */}
      <div className="arena__top">
        <div className="arena__clock-slot">
          <DisplayClock match={match} />
        </div>
        <div className="arena__phase-slot">
          <ClockPhaseLabel match={match} />
        </div>
      </div>
      <div className="arena__body">
        {/* Crests left and right with the score between them. The blank square
            keeps a crest without a logo in line with the other side. */}
        <div className="arena__play">
          <DisplayCrest side="A" logo={a.logo} />
          <div className="arena__center">
            {/* No zero padding. A scoreboard that shows 0 as "00" is showing a
                placeholder nobody asked for, and a clock still needs its leading
                zero, but a point count does not. */}
            <div className="arena__scoreline" style={arenaScoreStyle(a.points, b.points)}>
              <DigitalReadout
                className="arena__score"
                value={String(a.points)}
                label={t('a11y.points', { name: a.name, points: a.points })}
                animate
              />
              <span className="arena__colon" aria-hidden="true">
                <span />
                <span />
              </span>
              <DigitalReadout
                className="arena__score"
                value={String(b.points)}
                label={t('a11y.points', { name: b.name, points: b.points })}
                animate
              />
            </div>
          </div>
          <DisplayCrest side="B" logo={b.logo} />
        </div>
        {/* Both names sit below the score, one per half of the board, so each
            name gets far more width than the strip under its own crest. */}
        <div className="arena__names">
          <DisplayTeamName side="A" data={a} />
          <DisplayTeamName side="B" data={b} />
        </div>
        {match.state === 'FINISHED' ? (
          <span className="arena__result">
            {t('score.winner')} {match.winnerId ? nameOf(state, match.winnerId) : t('score.draw')}
          </span>
        ) : null}
        {match.state === 'FINISHED' && !isRealMatch(match) ? (
          <span className="arena__result">{t('disp.noScore')}</span>
        ) : null}
      </div>
    </div>
  );
}

/** Full-width row pair used by the projector display. */
export function DisplayRows({ state, match }: { state: TournamentState; match: Match }) {
  const [a, b] = sidesOf(state, match);
  const { t } = useI18n();

  return (
    <div className="disp-board__body">
      {[
        { side: 'A' as const, data: a },
        { side: 'B' as const, data: b },
      ].map(({ side, data }) => (
        <div key={side} className="disp-row">
          <span className="disp-row__name">
            <TeamCrest logo={data.logo} size="lg" className="disp-row__crest" />
            <span className="disp-row__label">
              {data.name}
              {data.team ? <span className="disp-row__team"> · {data.team}</span> : null}
            </span>
          </span>
          <span className="disp-row__points tnum" aria-label={t('score.points', { n: data.points })}>
            {data.points}
          </span>
        </div>
      ))}
    </div>
  );
}

export function FieldTitleBar({
  state,
  fieldId,
  match,
  right,
}: {
  state: TournamentState;
  fieldId: FieldId;
  match: Match | null;
  right?: React.ReactNode;
}) {
  const field = state.fields[fieldId];
  const { t } = useI18n();

  return (
    <header className="field__head">
      <div className="row g3" style={{ minWidth: 0 }}>
        <span className="field__name">{fieldDisplayName(field.name, fieldId, asTranslate(t))}</span>
        {match ? (
          <span className="field__meta">
            {match.roundName} · {t('dialog.matchLabel', { n: match.position + 1 })}
            {match.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
          </span>
        ) : (
          <span className="field__meta">{t('op.noMatchAssigned')}</span>
        )}
      </div>
      <div className="row g2">
        {match ? <MatchStateBadge state={match.state} /> : <Badge>{t('field.free')}</Badge>}
        {right}
      </div>
    </header>
  );
}

export function WaitingHint({ state, match }: { state: TournamentState; match: Match }) {
  const { t } = useI18n();
  const reason = waitingReason(state, match, asTranslate(t));

  if (!reason) return null;

  return <p className="hint">{reason}</p>;
}

export function WinnerLine({ state, match }: { state: TournamentState; match: Match }) {
  const { t } = useI18n();

  if (match.state !== 'FINISHED') return null;

  if (!match.winnerId) {
    return <p className="small dim">{t('score.endedAsDraw')}</p>;
  }

  return (
    <p className="small">
      {t('score.winner')}: <strong>{nameOf(state, match.winnerId)}</strong>
      {match.loserId ? (
        <span className="faint"> · {t('score.eliminated', { name: nameOf(state, match.loserId) })}</span>
      ) : null}
    </p>
  );
}
