/**
 * The hall-wide display screens.
 *
 * `DisplayPage` draws the score boards; this file draws the *other* things the
 * same projector has to be able to show — the pause notice between games, the
 * club crest, the wall clock, the tables and the running order. They are
 * separate from the boards because they are not scoreboards: they have no
 * per-field split, they are read rather than watched, and the only state they
 * own is the one line the host typed for the pause screen.
 *
 * Every screen here is a function of server state alone. Nothing fetches, and
 * nothing but the clock screen ticks locally — the projector must keep working
 * when the WLAN drops, which is the whole promise of the app.
 */
import { useEffect, useMemo, useState } from 'react';
import type { FieldId, Match, TournamentState } from '../../shared/types';
import {
  fieldDisplayName,
  fieldIds,
  isRealMatch,
  logoOf,
  matchAtBreak,
  nameOf,
  nextMatchForField,
  stateForField,
  tournamentNameForField,
} from '../../shared/matchUtils';
import { computeResults, type TournamentResults } from '../../shared/stats';
import { useBreakRemaining, useNow } from '../lib/hooks';
import { clubLogoSrc, useLogos } from '../lib/logos';
import { intlTag } from '../lib/i18n';
import { asTranslate, useI18n } from '../lib/useI18n';
import { competitionProgress, gamesForResults, isOnNow, roundNameLabel } from '../lib/radball';
import { cx, formatClock, formatTime } from '../lib/util';
import { Empty, MatchStateBadge, useMatchStateLabel } from './primitives';
import { ClockPhaseLabel, DisplayRows, MatchClock, DigitalReadout, sidesOf } from './scoreboard';
import { TeamCrest, CrestWithName } from './TeamCrest';
import { RadballStandings } from './RadballStandings';
import { CustomStandings } from './CustomStandings';
import { playingGameFor, type PlayingGame, type SideStanding } from '../lib/displayStandings';

/** The screens this file knows how to draw. `scores` is drawn by `DisplayPage`. */
export function DisplayScreenView({
  screen,
  state,
  message,
  fieldIds = [],
}: {
  screen: string;
  state: TournamentState;
  message?: string | null;
  /**
   * The fields this display belongs to. The pause screen shows the game being
   * played on them: a display belongs to one field, the combined display to
   * all of them.
   */
  fieldIds?: FieldId[];
}) {
  const resolved = message !== undefined ? message : (state.settings.displayMessage ?? null);

  switch (screen) {
    case 'pause':
      return <PauseScreen state={state} message={resolved} fieldIds={fieldIds} />;
    case 'logo': {
      // A single-field display names the tournament loaded on that field, not
      // the one the desk happens to have loaded last.
      const fieldId = fieldIds.length === 1 ? fieldIds[0] : undefined;

      return <LogoScreen state={state} message={resolved} fieldId={fieldId} />;
    }

    case 'clock':
      return <ClockScreen state={state} />;
    case 'standings':
      return <StandingsScreen state={state} />;
    case 'results':
      return <ResultsScreen state={state} />;
    case 'rotation':
      return <RotationScreen state={state} />;
    default:
      return null;
  }
}

/** The tournament name a screen falls back to before one exists. */
function tournamentName(state: TournamentState, fieldId?: FieldId): string {
  // A field can play its own parked tournament; read that field's name first.
  const fieldName = fieldId ? tournamentNameForField(state, fieldId) : null;

  return fieldName ?? state.tournament?.name ?? state.settings.tournamentName;
}

/**
 * The pause notice, with the game that is stopping.
 *
 * "PAUSE" on its own tells the hall that the game stopped and nothing else.
 * What the hall wants to know then is the game itself: the two teams playing
 * and the score they are playing. The tables can wait -- a break lasts a
 * couple of minutes, and the race the other groups are running is not the
 * race the people in front of this screen are watching.
 *
 * So it is the game on *this* display's field: two fields run two groups in
 * parallel, and the other group's game would be a different answer to the
 * same question.
 */
function PauseScreen({
  state,
  message,
  fieldIds,
}: {
  state: TournamentState;
  message?: string | null;
  fieldIds: FieldId[];
}) {
  const { t } = useI18n();
  const text = (message ?? state.settings.displayMessage ?? '').trim();
  // A field can be showing a parked tournament: its matches live in that field's
  // own state view, not in the global one. Read the game from the same view the
  // score board uses, or the pause notice ends up with no game to show.

  const paused = useMemo(() => {
    for (const fieldId of fieldIds) {
      const fieldState = stateForField(state, fieldId);
      const game = playingGameFor(fieldState, [fieldId]);

      if (game) return { fieldId, state: fieldState, game };
    }

    return null;
  }, [state, fieldIds]);

  const game = paused?.game ?? null;
  // The break counts itself down on the wall, so the hall can see how long
  // the pause has been running.

  const breakMs = useBreakRemaining(
    paused ? matchAtBreak(paused.state, [paused.fieldId]) : matchAtBreak(state, fieldIds),
  );

  // What the hall prepares for while the game is stopped: the fixture behind
  // this one in the same field's queue.
  const nextUp = useMemo(() => {
    if (!paused) return null;
    const match = nextMatchForField(paused.state, paused.fieldId, paused.game.match.id);

    if (!match) return null;

    return {
      a: nameOf(paused.state, match.participantAId),
      b: nameOf(paused.state, match.participantBId),
    };
  }, [paused]);

  return (
    <div className={cx('dsp dsp--pause', game && 'dsp--pause--game')}>
      <span className="dsp__headline">{t('display.pause')}</span>
      {breakMs !== null ? (
        <span className="dsp__break tnum" title={t('break.label')}>
          {formatClock(breakMs)}
        </span>
      ) : null}
      {text ? <p className="dsp__message">{text}</p> : null}
      {paused && game ? <PlayingGamePanel state={paused.state} game={game} nextUp={nextUp} /> : null}
    </div>
  );
}

/**
 * The game being played, as a bare duel: the two team names flank the live
 * score exactly the way the score board shows them. No table heading, no field
 * label and no standing record -- at a break the hall wants the game itself,
 * not the paperwork around it. The next fixture on the field sits underneath
 * as a quiet line, so the hall knows what to get ready for.
 */
function PlayingGamePanel({
  state,
  game,
  nextUp,
}: {
  state: TournamentState;
  game: PlayingGame;
  nextUp: { a: string; b: string } | null;
}) {
  const { t } = useI18n();
  const match = game.match;

  return (
    <section className="dsp__game">
      <div className="dsp__game-duel">
        <GameSide state={state} side={game.home} />
        <span className="dsp__game-score tnum">
          {match.scoreA} : {match.scoreB}
        </span>
        <GameSide state={state} side={game.away} />
      </div>
      {nextUp ? (
        <div className="dsp__next">
          <span className="dsp__next-label">{t('queue.upNext')}</span>
          <div className="dsp__next-teams">
            <span className="dsp__next-side dsp__next-side--a">{nextUp.a}</span>
            <span className="dsp__next-vs">{t('setup.custom.vs')}</span>
            <span className="dsp__next-side dsp__next-side--b">{nextUp.b}</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** One side of the duel: its crest and name, with no table record underneath. */
function GameSide({ state, side }: { state: TournamentState; side: SideStanding | null }) {
  if (!side || !side.teamId) return <span className="dsp__game-side" />;

  return (
    <div className="dsp__game-side">
      <TeamCrest logo={logoOf(state, side.teamId)} size="xl" />
      <span className="dsp__game-name">{nameOf(state, side.teamId)}</span>
    </div>
  );
}

function LogoScreen({
  state,
  message,
  fieldId,
}: {
  state: TournamentState;
  message?: string | null;
  /** The field whose display this is; its own tournament name wins. */
  fieldId?: FieldId;
}) {
  const { t } = useI18n();
  const text = (message ?? state.settings.displayMessage ?? '').trim();
  // The club logo is a file the host dropped into the logos folder. It wins over
  // the older uploaded data URL so swapping the file is all the host has to do.
  const src = clubLogoSrc(useLogos()) ?? state.settings.logoDataUrl ?? '/favicon.svg';

  return (
    <div className="dsp dsp--logo">
      {/* Only local assets: the venue WLAN is the only network there is. */}
      <img className="dsp__logo" src={src} alt="" />
      <span className="dsp__logo-name">{tournamentName(state, fieldId) || t('app.name')}</span>
      {text ? <p className="dsp__message">{text}</p> : null}
    </div>
  );
}

/**
 * The clock screen, in the style the host picked.
 *
 * The hall clock (the original) shows the wall time with the running games
 * under it. The digital and the wall clock are the same wall time in two other
 * dresses, and both carry the running games as well: listed under the digital
 * readout, and on the wall clock either flanking the face (two games) or under
 * it (one game) -- a lone game never hangs off one side of an empty wall.
 */
function ClockScreen({ state }: { state: TournamentState }) {
  const now = useNow(1000);
  const style = state.settings.clockStyle ?? 'classic';

  if (style === 'digital') return <DigitalClock state={state} now={now} />;

  if (style === 'analog') return <AnalogClock state={state} now={now} />;

  return <HallClock state={state} now={now} />;
}

/**
 * The matches currently on a field, in field order. This is what makes a clock
 * screen more than a bigger copy of the time already printed in the footer:
 * every clock dress shows the hall what each field is playing and for how long.
 */
function runningMatches(state: TournamentState): Match[] {
  return Object.values(state.fields)
    .map((field) => (field.matchId ? state.matches[field.matchId] ?? null : null))
    .filter(
      (match): match is Match =>
        match !== null && match.state !== 'FINISHED' && match.state !== 'CANCELLED',
    );
}

/**
 * One running game as a scoreboard duel: the two team names flank the live
 * score, and the game's own clock sits centred under it. The field label
 * travels above the box, so every clock style reads the same way.
 */
function ClockDuel({ state, match }: { state: TournamentState; match: Match }) {
  const [a, b] = sidesOf(state, match);

  return (
    <div className="dsp__clocks-duel">
      <span className="dsp__clocks-team">{a.name}</span>
      <span className="dsp__clocks-standing tnum">
        <span className="dsp__clocks-score">
          {a.points} : {b.points}
        </span>
        <MatchClock match={match} className="dsp__clocks-time" />
      </span>
      <span className="dsp__clocks-team">{b.name}</span>
    </div>
  );
}

/** The running games as a row list -- the field named over its duel box. */
function RunningMatchList({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const running = runningMatches(state);

  if (running.length === 0) return null;

  return (
    <ul className="dsp__clocks">
      {running.map((match) => (
        <li className="dsp__clocks-row" key={match.id}>
          <span className="dsp__clocks-field">
            {match.fieldId ? fieldDisplayName(state.fields[match.fieldId]?.name, match.fieldId, asTranslate(t)) : ''}
          </span>
          <ClockDuel state={state} match={match} />
        </li>
      ))}
    </ul>
  );
}

/** The original clock screen: wall time, date, and the match clocks under it. */
function HallClock({ state, now }: { state: TournamentState; now: number }) {
  const { locale } = useI18n();

  const date = new Intl.DateTimeFormat(intlTag(locale, 'date'), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  return (
    <div className="dsp dsp--clock dsp--time">
      <time className="dsp__clock tnum" dateTime={new Date(now).toISOString()}>
        {formatTime(now, locale)}
      </time>
      <span className="dsp__clock-date">{date}</span>
      <RunningMatchList state={state} />
    </div>
  );
}

/**
 * The digital clock: the score boards' own seven-segment counter, showing the
 * wall time. Amber digits like the points counter, seconds included, with the
 * date and the running games beneath -- the hall clock's rows in the digital
 * dress.
 */
function DigitalClock({ state, now }: { state: TournamentState; now: number }) {
  const { locale, t } = useI18n();

  const date = new Intl.DateTimeFormat(intlTag(locale, 'date'), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  const time = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const value = `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`;

  return (
    <div className="dsp dsp--digital dsp--time">
      <DigitalReadout
        className="dsp__digital-readout"
        value={value}
        label={`${t('display.screen.clock')}: ${value}`}
      />
      <span className="dsp__clock-date">{date}</span>
      <RunningMatchList state={state} />
    </div>
  );
}

/**
 * The analog wall clock: numerals, a minute track and three hands. With two
 * games running the first field's game sits on the left and the second's on
 * the right, the face dead centre; with just one game, that game's standing
 * sits under the clock rather than leaving half the wall empty.
 *
 * Drawn rather than photographed so it scales to any projector, but composed
 * like a real hall clock: the hours read as numbers, a thin tick per minute
 * sits on the rim, and every hand carries a short tail on the far side of the
 * pin -- a stick from the centre outwards alone reads as a mockup, not a clock.
 */
function AnalogClock({ state, now }: { state: TournamentState; now: number }) {
  const { locale } = useI18n();

  const date = new Intl.DateTimeFormat(intlTag(locale, 'date'), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  const time = new Date(now);
  const second = time.getSeconds();
  const minute = time.getMinutes() + second / 60;
  const hour = (time.getHours() % 12) + minute / 60;

  // A point on the face from its centre: angles run clockwise from twelve,
  // the way a clock is read. A negative radius lands on the far side, which is
  // how a hand's tail is drawn without a second geometry helper.
  const point = (angleDeg: number, radius: number) => {
    const rad = (angleDeg * Math.PI) / 180;

    return { x: 100 + Math.sin(rad) * radius, y: 100 - Math.cos(rad) * radius };
  };

  const hourEnd = point(hour * 30, 41);
  const hourTail = point(hour * 30, -9);
  const minuteEnd = point(minute * 6, 67);
  const minuteTail = point(minute * 6, -10);
  const secondEnd = point(second * 6, 76);
  const secondTail = point(second * 6, -18);
  const running = runningMatches(state);
  // Two games flank the face; a lone one moves under it so a half-empty row
  // does not read as a broken wall.
  const flanked = running.length >= 2;

  return (
    <div className="dsp dsp--analog dsp--time">
      <div className={`dsp__analog-row${flanked ? '' : ' dsp__analog-row--stacked'}`}>
        {flanked ? <AnalogSideMatch state={state} match={running[0]} side="left" /> : null}
        <div className="dsp__analog-face-col">
          <svg
            className="dsp__analog"
            viewBox="0 0 200 200"
            role="presentation"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="100" cy="100" r="95" className="dsp__analog-face" />
            <circle cx="100" cy="100" r="90.5" className="dsp__analog-inner" />
            {/* The minute track: one thin tick per minute, the hour marks bolder. */}
            {Array.from({ length: 60 }, (_, i) => {
              const start = point(i * 6, i % 5 === 0 ? 78.5 : 84);
              const end = point(i * 6, 89);

              return (
                <line
                  key={i}
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  className={i % 5 === 0 ? 'dsp__analog-tick' : 'dsp__analog-tick dsp__analog-tick--minor'}
                />
              );
            })}
            {/* The hours, as numbers: twelve sits at the top, then one to eleven. */}
            {Array.from({ length: 12 }, (_, i) => {
              const pos = point(i * 30, 65);

              return (
                <text key={i} x={pos.x} y={pos.y} className="dsp__analog-numeral">
                  {i === 0 ? '12' : i}
                </text>
              );
            })}
            <line
              x1={hourTail.x}
              y1={hourTail.y}
              x2={hourEnd.x}
              y2={hourEnd.y}
              className="dsp__analog-hand dsp__analog-hand--hour"
            />
            <line
              x1={minuteTail.x}
              y1={minuteTail.y}
              x2={minuteEnd.x}
              y2={minuteEnd.y}
              className="dsp__analog-hand dsp__analog-hand--minute"
            />
            <line
              x1={secondTail.x}
              y1={secondTail.y}
              x2={secondEnd.x}
              y2={secondEnd.y}
              className="dsp__analog-hand dsp__analog-hand--second"
            />
            <circle cx="100" cy="100" r="4.8" className="dsp__analog-pin" />
            <circle cx="100" cy="100" r="1.8" className="dsp__analog-pin-dot" />
          </svg>
          <span className="dsp__clock-date">{date}</span>
        </div>
        {flanked ? (
          <AnalogSideMatch state={state} match={running[1]} side="right" />
        ) : running[0] ? (
          <AnalogSideMatch state={state} match={running[0]} side="under" />
        ) : null}
      </div>
    </div>
  );
}

/**
 * One running game on the wall clock: the field named over its duel box -- the
 * same standing the row styles show, sized for the wall. It sits beside the
 * face when two games run, or under it when there is only one.
 */
function AnalogSideMatch({
  state,
  match,
  side,
}: {
  state: TournamentState;
  match: Match;
  side: 'left' | 'right' | 'under';
}) {
  const { t } = useI18n();

  return (
    <div className={`dsp__analog-side dsp__analog-side--${side}`}>
      <span className="dsp__analog-side-field">
        {match.fieldId ? fieldDisplayName(state.fields[match.fieldId]?.name, match.fieldId, asTranslate(t)) : ''}
      </span>
      <ClockDuel state={state} match={match} />
    </div>
  );
}

function StandingsScreen({ state }: { state: TournamentState }) {
  const { t } = useI18n();

  // A custom tournament's groups and final places are server state too. The
  // same component Results uses draws them.
  if (state.custom) {
    return (
      <div className="dsp dsp--standings">
        <h2 className="dsp__title">{t('nav.standings')}</h2>
        <div className="dsp__tables">
          <CustomStandings state={state} />
        </div>
      </div>
    );
  }

  // A Radball competition is ranked group by group and the server already
  // publishes those tables, so the display prints them as they are.
  if (state.radball) {
    return (
      <div className="dsp dsp--standings">
        <h2 className="dsp__title">{t('nav.standings')}</h2>
        <div className="dsp__tables">
          <RadballStandings state={state} />
        </div>
      </div>
    );
  }

  return <GenericStandings state={state} />;
}

/** The ranked table for a knockout, derived from the live bracket. */
function GenericStandings({ state }: { state: TournamentState }) {
  const { t } = useI18n();

  const rows = useMemo(
    () =>
      computeResults(state)
        .rows.filter((row) => row.played > 0)
        .sort((a, b) => (a.place ?? 999) - (b.place ?? 999)),
    [state],
  );

  return (
    <div className="dsp dsp--standings">
      <h2 className="dsp__title">{t('nav.standings')}</h2>
      {rows.length === 0 ? (
        <Empty>{t('results.noMatches')}</Empty>
      ) : (
        <GenericStandingsTable state={state} rows={rows} />
      )}
    </div>
  );
}

/** The table itself, so the pause screen can print the same one under its notice. */
function GenericStandingsTable({ state, rows }: { state: TournamentState; rows: TournamentResults['rows'] }) {
  const { t } = useI18n();

  return (
    <table className="table dsp-table">
      <thead>
        <tr>
          <th className="num">#</th>
          <th>{t('results.participant')}</th>
          <th className="num">{t('results.played')}</th>
          <th className="num">{t('results.won')}</th>
          <th className="num">{t('results.drawn')}</th>
          <th className="num">{t('results.lost')}</th>
          <th className="num">{t('results.for')}</th>
          <th className="num">{t('results.against')}</th>
          <th className="num">{t('results.diff')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.participantId}>
            <td className="num faint tnum">{row.place ?? '—'}</td>
            <td>
              <CrestWithName logo={logoOf(state, row.participantId)} name={row.name} />
            </td>
            <td className="num tnum">{row.played}</td>
            <td className="num tnum">{row.wins}</td>
            <td className="num tnum">{row.draws}</td>
            <td className="num tnum">{row.losses}</td>
            <td className="num tnum">{row.pointsFor}</td>
            <td className="num tnum">{row.pointsAgainst}</td>
            <td className="num tnum">{row.pointDifference > 0 ? `+${row.pointDifference}` : row.pointDifference}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The running order: every fixture and what happened to it.
 *
 * The list reads the way the hall follows an event: the games on a field right
 * now first, then the ones still waiting to be played in playing order, and
 * the games that have been played -- newest first -- at the bottom
 * (`gamesForResults`). A flat playing order interleaved finished games into
 * the middle of the list, so the wall skipped back and forth through the
 * schedule as it scrolled.
 *
 * The `#` column is the row's place in that list. The list puts the games on
 * a field first, so taking the number from the playing order printed "2, 1,
 * 3" -- the hoisted game carried its fixture number while the game before it
 * sat lower down. A column of ascending numbers is what a reader expects.
 */
function ResultsScreen({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const say = asTranslate(t);
  const stateLabel = useMatchStateLabel();
  const progress = useMemo(() => competitionProgress(state), [state]);
  const fixtures = useMemo(() => gamesForResults(state), [state]);
  // The same "on now" rule the games tab uses: live states plus games sitting
  // on a field. On a wall the running order is mostly a record; this is the
  // one part a viewer needs to find without searching a table of twenty rows.
  const live = useMemo(() => fixtures.filter((match) => isOnNow(state, match)), [fixtures, state]);

  return (
    <div className="dsp dsp--results">
      <div className="dsp__results-head">
        <h2 className="dsp__title">{t('display.spielplan')}</h2>
        <span className="dsp__subject">
          {t('a11y.progress', { done: progress.finished, total: progress.total, label: t('results.played') })}
        </span>
      </div>
      {live.length > 0 ? (
        <section className="dsp-now" aria-label={t('games.now')}>
          <h3 className="dsp-now__title">
            <span className="dsp-now__dot" aria-hidden="true" /> {t('games.now')}
          </h3>
          <div className="dsp-now__games">
            {live.map((match) => (
              <div className="dsp-now__game" key={match.id}>
                <span className="dsp-now__field">
                  {match.fieldId
                    ? fieldDisplayName(state.fields[match.fieldId]?.name, match.fieldId, asTranslate(t))
                    : ''}
                </span>
                <span className="dsp-now__teams">
                  {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                  {nameOf(state, match.participantBId)}
                </span>
                <span className="dsp-now__score tnum">
                  {match.scoreA} : {match.scoreB}
                </span>
                {match.state === 'FINISHED' ? null : (
                  <span className="dsp-now__clock">
                    <ClockPhaseLabel match={match} />
                    <MatchClock match={match} className="dsp-now__time" />
                  </span>
                )}
                <span className={cx('disp-state', `disp-state--${match.state}`)}>{stateLabel(match.state)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {fixtures.length === 0 ? (
        <Empty>{t('results.noMatches')}</Empty>
      ) : (
        <table className="table dsp-table dsp-table--fixtures">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>{t('round.round')}</th>
              <th>{t('results.match')}</th>
              <th className="num">{t('a11y.score')}</th>
              <th>{t('results.field')}</th>
            </tr>
          </thead>
          <tbody>
            {fixtures.map((match, index) => {
              // What the score column shows: a finished game its result, a
              // running one its current score -- even at 0 : 0, because
              // "RUNNING" tells the hall nothing the column is for. Paused and
              // halftime keep their pill: it says why the game is not moving.
              const started =
                match.scoreA > 0 ||
                match.scoreB > 0 ||
                match.state === 'FINISHED' ||
                match.state === 'RUNNING';

              return (
                <tr key={match.id} className={isOnNow(state, match) ? 'dsp-row--live' : undefined}>
                  <td className="num faint tnum">{index + 1}</td>
                  <td className="dim nowrap">{roundNameLabel(match.roundName, say)}</td>
                  <td>
                    <span className="dsp-fixture">
                      <span className="dsp-fixture__side">
                        <TeamCrest logo={logoOf(state, match.participantAId)} size="sm" />
                        <span className={cx(match.winnerId && match.winnerId === match.participantAId && 'dsp-fixture__winner')}>
                          {nameOf(state, match.participantAId)}
                        </span>
                      </span>
                      <span className="faint">vs</span>
                      <span className="dsp-fixture__side">
                        <span className={cx(match.winnerId && match.winnerId === match.participantBId && 'dsp-fixture__winner')}>
                          {nameOf(state, match.participantBId)}
                        </span>
                        <TeamCrest logo={logoOf(state, match.participantBId)} size="sm" />
                      </span>
                    </span>
                  </td>
                  <td className="num tnum">
                    {started ? (
                      <span className="dsp-scorecell">
                        <span>
                          {match.scoreA} : {match.scoreB}
                        </span>
                        {isOnNow(state, match) && match.state !== 'FINISHED' ? (
                          <span className="dsp-scorecell__clock">
                            <ClockPhaseLabel match={match} />
                            <MatchClock match={match} />
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <MatchStateBadge state={match.state} />
                    )}
                  </td>
                  <td className="dim nowrap">
                    {match.fieldId
                      ? fieldDisplayName(state.fields[match.fieldId]?.name, match.fieldId, asTranslate(t))
                      : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/**
 * How long each half of the rotation stays up. Long enough to actually read a
 * table of ten rows from across a hall, short enough that the schedule comes
 * back while people are still looking at the wall.
 */
const ROTATION_PERIOD_MS = 15_000;

/**
 * Standings and schedule on one wall, taking turns.
 *
 * Between games the projector has two things worth saying -- where every team
 * stands, and what is still to be played -- and neither is more important than
 * the other. This screen shows both by alternating between them on a fixed
 * beat, so the host parks the wall here and stops switching. The screens
 * themselves are the ordinary ones, so the wall shows exactly what those two
 * tiles show, nothing new to maintain.
 */
function RotationScreen({ state }: { state: TournamentState }) {
  const [phase, setPhase] = useState<'standings' | 'results'>('standings');

  useEffect(() => {
    const id = window.setInterval(
      () => setPhase((current) => (current === 'standings' ? 'results' : 'standings')),
      ROTATION_PERIOD_MS,
    );

    return () => window.clearInterval(id);
  }, []);

  return phase === 'standings' ? (
    <StandingsScreen state={state} />
  ) : (
    <ResultsScreen state={state} />
  );
}

/**
 * The Infos wall's live score board: one board per playing field, all at once.
 *
 * The wall is hall-wide, so it cannot show one field's own screen. This view
 * takes the combined display's rows and clock for every field the tournament
 * plays on, so both games -- teams, scores and running time -- stay visible at
 * the same time. It reads each field's own state view, the same way the wall
 * boards do, so parked tournaments keep their matches.
 */
export function InfosScoresScreen({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const ids = fieldIds(state);

  return (
    <div
      className={cx(
        'disp__grid',
        ids.length <= 1 && 'disp__grid--two',
        ids.length === 2 && 'disp__grid--split',
        ids.length > 2 && 'disp__grid--many',
      )}
    >
      {ids.map((fieldId) => {
        const boardState = stateForField(state, fieldId);
        const field = boardState.fields[fieldId];
        const match = field?.matchId ? boardState.matches[field.matchId] ?? null : null;

        return (
          <section
            className="disp-board"
            key={fieldId}
            aria-label={fieldDisplayName(field?.name, fieldId, asTranslate(t))}
          >
            <header className="disp-board__head">
              <span className="disp-board__field">
                {fieldDisplayName(field?.name, fieldId, asTranslate(t))}
              </span>
              <span className="disp-board__meta">
                {match ? (
                  <ClockPhaseLabel match={match} />
                ) : (
                  <span className="disp-state disp-state--WAITING">{t('disp.noMatch')}</span>
                )}
              </span>
            </header>
            {match ? (
              <>
                <DisplayRows state={boardState} match={match} />
                <div className="disp-clock">
                  <MatchClock match={match} className="disp-clock__value" />
                  {match.state === 'FINISHED' ? (
                    <span className="disp-clock__label">
                      {t('score.winner')} {match.winnerId ? nameOf(boardState, match.winnerId) : t('score.draw')}
                    </span>
                  ) : null}
                  {match.state === 'FINISHED' && !isRealMatch(match) ? (
                    <span className="disp-clock__label">{t('disp.noScore')}</span>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="disp-idle">{t('disp.waiting')}</div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The Infos wall (`/display/infos`), on one beat.
 *
 * The projector already knows four pictures that tell the hall something
 * without a game on them -- the club crest, the wall clock, the tables and the
 * running order -- and the host has always had to pick one of them. This wall
 * shows all four in turn, so a hall between games keeps getting the crest, the
 * time, where everybody stands and what is still to be played without anyone
 * touching a control.
 *
 * It is a display of its own rather than a screen a field can be switched to:
 * the wall always runs these views, so it follows no `displayScreens` setting.
 * Each turn draws the same component the screen of that name draws, with the
 * message and clock style the settings carry, and it moves on the same
 * 15-second beat as *Standings & Schedule*.
 */
const INFOS_SCREENS = ['logo', 'clock', 'standings', 'results'] as const;

export function InfosScreen({ state, message }: { state: TournamentState; message?: string | null }) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const id = window.setInterval(
      () => setPhase((current) => (current + 1) % INFOS_SCREENS.length),
      ROTATION_PERIOD_MS,
    );

    return () => window.clearInterval(id);
  }, []);

  const showing = INFOS_SCREENS[phase] ?? 'logo';

  switch (showing) {
    case 'clock':
      return <ClockScreen state={state} />;
    case 'standings':
      return <StandingsScreen state={state} />;
    case 'results':
      return <ResultsScreen state={state} />;
    default:
      return <LogoScreen state={state} message={message} />;
  }
}
