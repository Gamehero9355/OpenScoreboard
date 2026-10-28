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
import { fieldDisplayName, logoOf, matchAtBreak, nameOf } from '../../shared/matchUtils';
import { computeResults, type TournamentResults } from '../../shared/stats';
import { useBreakRemaining, useNow } from '../lib/hooks';
import { intlTag } from '../lib/i18n';
import { asTranslate, useI18n } from '../lib/useI18n';
import { competitionFixtures, competitionProgress, gamesForResults, groupNameLabel, roundNameLabel } from '../lib/radball';
import { cx, formatClock, formatTime } from '../lib/util';
import { Empty, MatchStateBadge } from './primitives';
import { MatchClock, DigitalReadout } from './scoreboard';
import { TeamCrest, CrestWithName } from './TeamCrest';
import { RadballStandings } from './RadballStandings';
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
    case 'logo':
      return <LogoScreen state={state} message={resolved} />;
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
function tournamentName(state: TournamentState): string {
  return state.tournament?.name ?? state.settings.tournamentName;
}

/**
 * The pause notice, with the game that is stopping.
 *
 * "PAUSE" on its own tells the hall that the game stopped and nothing else.
 * What the hall wants to know then is where *that game* stands: the two teams
 * playing, their position in the table they belong to, and the score they are
 * playing. Not the whole table -- a break lasts a couple of minutes, and the
 * race the other groups are running is not the race the people in front of this
 * screen are watching.
 *
 * So it is the game on *this* display's field: two fields run two groups in
 * parallel, and the other group's table would be a different answer to the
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
  const game = useMemo(() => playingGameFor(state, fieldIds), [state, fieldIds]);
  // The break counts itself down on the wall, so the hall can see how long
  // the pause has been running.
  const breakMatch = useMemo(() => matchAtBreak(state, fieldIds), [state, fieldIds]);
  const breakMs = useBreakRemaining(breakMatch);

  return (
    <div className={cx('dsp dsp--pause', game && 'dsp--pause--game')}>
      <span className="dsp__headline">{t('display.pause')}</span>
      {breakMs !== null ? (
        <span className="dsp__break tnum" title={t('break.label')}>
          {formatClock(breakMs)}
        </span>
      ) : null}
      <span className="dsp__subject">{tournamentName(state)}</span>
      {text ? <p className="dsp__message">{text}</p> : null}
      {game ? <PlayingGamePanel state={state} game={game} /> : null}
    </div>
  );
}

/**
 * The game being played, and where its two teams stand.
 *
 * The two sides face each other with the live score between them, the way the
 * score board shows them, and each side carries the number that answers "where
 * do they stand": its place in the table.
 */
function PlayingGamePanel({ state, game }: { state: TournamentState; game: PlayingGame }) {
  const { t } = useI18n();
  const say = asTranslate(t);
  const match = game.match;
  return (
    <section className="dsp__game">
      <header className="dsp__game-head">
        <h2 className="dsp__title">{game.groupName ? groupNameLabel(game.groupName, say) : t('nav.standings')}</h2>
        {game.fieldId ? (
          <span className="dsp__subject">
            {fieldDisplayName(state.fields[game.fieldId]?.name, game.fieldId, say)}
          </span>
        ) : null}
      </header>
      <div className="dsp__game-duel">
        <GameSide state={state} side={game.home} />
        <span className="dsp__game-score tnum">
          {match.scoreA} : {match.scoreB}
        </span>
        <GameSide state={state} side={game.away} />
      </div>
    </section>
  );
}

/**
 * One side of the game: its name and its record.
 *
 * The place in the table belongs to the record underneath, not in front of the
 * name: a number stuck to a team name reads as a shirt number.
 */
function GameSide({ state, side }: { state: TournamentState; side: SideStanding | null }) {
  const { t } = useI18n();
  if (!side || !side.teamId) return <span className="dsp__game-side" />;
  return (
    <div className="dsp__game-side">
      <TeamCrest logo={logoOf(state, side.teamId)} size="xl" />
      <span className="dsp__game-name">{nameOf(state, side.teamId)}</span>
      {/* The standing in the table's own shorthand: "Platz 3 · MP 1 · Pkt. 1".
          Spelling the record out would need a plural in every language --
          "1 Spiele" is wrong in German -- and the abbreviations are what the
          standings table itself prints, so the wall and the table speak the
          same language. */}
      <span className="dsp__game-record">
        {side.rank !== null ? `${t('results.rank')} ${side.rank} · ` : null}MP {side.played} ·{' '}
        {t('results.pts')} {side.points ?? '—'}
      </span>
    </div>
  );
}

function LogoScreen({ state, message }: { state: TournamentState; message?: string | null }) {
  const { t } = useI18n();
  const text = (message ?? state.settings.displayMessage ?? '').trim();
  return (
    <div className="dsp dsp--logo">
      {/* The host's uploaded crest, or the app's own mark. Never a remote
          asset: the venue WLAN is the only network there is. */}
      <img className="dsp__logo" src={state.settings.logoDataUrl ?? '/favicon.svg'} alt="" />
      <span className="dsp__logo-name">{tournamentName(state) || t('app.name')}</span>
      {text ? <p className="dsp__message">{text}</p> : null}
    </div>
  );
}

/**
 * The clock screen, in the style the host picked.
 *
 * The hall clock (the original) shows the wall time with the match clocks
 * under it. The digital and the wall clock are the same wall time in two
 * other dresses: a bare giant readout, or an analog face -- no games on
 * those two, they are clock screens, not schedule screens.
 */
function ClockScreen({ state }: { state: TournamentState }) {
  const now = useNow(1000);
  const style = state.settings.clockStyle ?? 'classic';
  if (style === 'digital') return <DigitalClock now={now} />;
  if (style === 'analog') return <AnalogClock now={now} />;
  return <HallClock state={state} now={now} />;
}

/** The original clock screen: wall time, date, and the match clocks under it. */
function HallClock({ state, now }: { state: TournamentState; now: number }) {
  const { locale, t } = useI18n();
  const running = useMemo(
    () =>
      Object.values(state.fields)
        .map((field) => (field.matchId ? state.matches[field.matchId] ?? null : null))
        .filter(
          (match): match is Match =>
            match !== null && match.state !== 'FINISHED' && match.state !== 'CANCELLED',
        ),
    [state],
  );
  const date = new Intl.DateTimeFormat(intlTag(locale, 'date'), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);
  return (
    <div className="dsp dsp--clock">
      <time className="dsp__clock tnum" dateTime={new Date(now).toISOString()}>
        {formatTime(now, locale)}
      </time>
      <span className="dsp__clock-date">{date}</span>
      {running.length > 0 ? (
        <ul className="dsp__clocks">
          {running.map((match) => (
            <li className="dsp__clocks-row" key={match.id}>
              <span className="dsp__clocks-field">
                {match.fieldId ? fieldDisplayName(state.fields[match.fieldId]?.name, match.fieldId, asTranslate(t)) : ''}
              </span>
              <span className="dsp__clocks-match">
                {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                {nameOf(state, match.participantBId)}
              </span>
              <MatchClock match={match} className="dsp__clocks-time" />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * The digital clock: the score boards' own seven-segment counter, showing the
 * wall time. Amber digits like the points counter, seconds included, with the
 * date beneath.
 */
function DigitalClock({ now }: { now: number }) {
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
    <div className="dsp dsp--digital">
      <DigitalReadout
        className="dsp__digital-readout"
        value={value}
        label={`${t('display.screen.clock')}: ${value}`}
      />
      <span className="dsp__clock-date">{date}</span>
    </div>
  );
}

/** The analog wall clock: a face with hour marks and three hands. */
function AnalogClock({ now }: { now: number }) {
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
  // A hand's endpoint from the face's centre: angles run clockwise from
  // twelve, the way a clock is read.
  const hand = (angleDeg: number, length: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    return { x: 100 + Math.sin(rad) * length, y: 100 - Math.cos(rad) * length };
  };
  const hourEnd = hand(hour * 30, 46);
  const minuteEnd = hand(minute * 6, 70);
  const secondEnd = hand(second * 6, 80);
  return (
    <div className="dsp dsp--analog">
      <svg
        className="dsp__analog"
        viewBox="0 0 200 200"
        role="presentation"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="100" cy="100" r="95" className="dsp__analog-face" />
        {Array.from({ length: 12 }, (_, i) => {
          const start = hand(i * 30, 81);
          const end = hand(i * 30, 90);
          return (
            <line key={i} x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="dsp__analog-tick" />
          );
        })}
        <line x1="100" y1="100" x2={hourEnd.x} y2={hourEnd.y} className="dsp__analog-hand dsp__analog-hand--hour" />
        <line
          x1="100"
          y1="100"
          x2={minuteEnd.x}
          y2={minuteEnd.y}
          className="dsp__analog-hand dsp__analog-hand--minute"
        />
        <line
          x1="100"
          y1="100"
          x2={secondEnd.x}
          y2={secondEnd.y}
          className="dsp__analog-hand dsp__analog-hand--second"
        />
        <circle cx="100" cy="100" r="4.5" className="dsp__analog-pin" />
      </svg>
      <span className="dsp__clock-date">{date}</span>
    </div>
  );
}

function StandingsScreen({ state }: { state: TournamentState }) {
  const { t } = useI18n();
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
 * The `#` column keeps the playing order's numbering (`fixtureList`), so a
 * game shows the same number here as on the results page and in the audit
 * log -- the list is grouped, the numbering is not renumbered.
 */
function ResultsScreen({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const say = asTranslate(t);
  const progress = useMemo(() => competitionProgress(state), [state]);
  const fixtures = useMemo(() => gamesForResults(state), [state]);
  const numbers = useMemo(
    () => new Map(fixtureList(state).map((match, index) => [match.id, index + 1])),
    [state],
  );
  return (
    <div className="dsp dsp--results">
      <div className="dsp__results-head">
        <h2 className="dsp__title">{t('display.spielplan')}</h2>
        <span className="dsp__subject">
          {t('a11y.progress', { done: progress.finished, total: progress.total, label: t('results.played') })}
        </span>
      </div>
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
                <tr key={match.id}>
                  <td className="num faint tnum">{numbers.get(match.id) ?? index + 1}</td>
                  <td className="dim nowrap">{roundNameLabel(match.roundName, say)}</td>
                  <td>
                    <span className="dsp-fixture">
                      <TeamCrest logo={logoOf(state, match.participantAId)} size="sm" />
                      <span className={cx(match.winnerId && match.winnerId === match.participantAId && 'dsp-fixture__winner')}>
                        {nameOf(state, match.participantAId)}
                      </span>
                      <span className="faint">vs</span>
                      <span className={cx(match.winnerId && match.winnerId === match.participantBId && 'dsp-fixture__winner')}>
                        {nameOf(state, match.participantBId)}
                      </span>
                      <TeamCrest logo={logoOf(state, match.participantBId)} size="sm" />
                    </span>
                  </td>
                  <td className="num tnum">
                    {started ? `${match.scoreA} : ${match.scoreB}` : <MatchStateBadge state={match.state} />}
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

/** Every fixture to list, in playing order, dropping nothing but cancelled ones. */
function fixtureList(state: TournamentState): Match[] {
  if (state.radball) return competitionFixtures(state);
  return state.matchOrder
    .map((id) => state.matches[id])
    .filter((match): match is Match => Boolean(match) && match.state !== 'CANCELLED');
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
