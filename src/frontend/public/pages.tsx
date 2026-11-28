/**
 * Public spectator pages. Every page reads only the public provider and hands
 * the hydrated state to the same presentational components the local
 * spectator pages use. No page renders a control, a form or a command.
 */
import { useMemo, type JSX, type ReactNode } from 'react';
import type { Match, TournamentState } from '../../shared/types';
import { displayMessageFor, publicDisplayScreenOf } from '../../shared/types';
import { computeResults } from '../../shared/stats';
import { fieldIds, nameOf } from '../../shared/matchUtils';
import { gamesForResults } from '../lib/radball';
import { useI18n } from '../lib/useI18n';
import { Link, useRoute } from '../lib/router';
import { cx } from '../lib/util';
import { Badge, Button, Empty, MatchStateBadge, PageHeader, Panel } from '../components/primitives';
import { BracketView } from '../components/BracketView';
import { DisplayScreenView } from '../components/displayScreens';
import { GamesTable } from '../components/GamesTable';
import { usePublicClient, usePublicSnapshot, usePublicViews } from './PublicTournamentProvider';
import { stateFromPublic } from './model';
import { PublicScoreboards } from './PublicScoreboards';
import { PublicStandingsSchedule } from './PublicStandingsSchedule';

function usePublicState(): TournamentState | null {
  const { publicState } = usePublicSnapshot();
  const { selected } = usePublicViews();

  return useMemo(() => (publicState ? stateFromPublic(publicState, selected) : null), [publicState, selected]);
}

function Connections(): JSX.Element {
  const { connection, error } = usePublicSnapshot();
  const { t } = useI18n();

  const key =
    connection === 'live'
      ? 'conn.live'
      : connection === 'connecting'
        ? 'conn.connecting'
        : connection === 'reconnecting'
          ? 'conn.reconnecting'
          : 'conn.offline';

  return (
    <span className="row g2" title={error ?? undefined}>
      <Badge tone={connection === 'live' ? 'live' : connection === 'offline' ? 'danger' : 'warn'}>{t(key)}</Badge>
    </span>
  );
}

function PublicLoading(): JSX.Element {
  const { connection, error } = usePublicSnapshot();
  const client = usePublicClient();
  const { t } = useI18n();

  return (
    <div className="empty stack g2">
      {connection === 'error' || connection === 'offline' ? (
        <p className="hint">{error ?? t('conn.offline')}</p>
      ) : null}
      <p>{t('conn.connecting')}…</p>
      <Button size="sm" onClick={() => void client.refresh()}>
        {t('action.retry')}
      </Button>
    </div>
  );
}

function Header(): JSX.Element {
  const state = usePublicState();
  const { options, selected, setSelected } = usePublicViews();
  const route = useRoute();
  const { t } = useI18n();
  const current = route.path === '/' ? '/display' : route.path;

  const item = (to: string, label: string): JSX.Element => (
    <Link to={to} className="nav__item" aria-current={current === to ? 'page' : undefined}>
      {label}
    </Link>
  );

  return (
    <header className="topbar">
      <Link to="/display" className="brand">
        <img className="brand__mark" src="/favicon.svg" alt="" width={26} height={26} />
        <span className="brand__text">
          <span className="brand__title">{state?.settings.tournamentName ?? t('app.name')}</span>
          <span className="brand__sub">{t('role.spectator')}</span>
        </span>
      </Link>
      <nav className="nav" aria-label={t('a11y.mainNav')}>
        {item('/display', t('nav.display'))}
        {item('/bracket', t('nav.bracket'))}
        {item('/games', t('nav.games'))}
        {item('/results', t('nav.results'))}
      </nav>
      <span className="topbar__spacer" />
      {options.length > 1 ? (
        <label className="row g2">
          <span className="label">{t('results.viewTournament')}</span>
          <select
            className="select"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            aria-label={t('results.viewTournament')}
          >
            {options.map((option) => (
              <option key={option.key} value={option.key}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Connections />
    </header>
  );
}

function Shell({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="app">
      <Header />
      <main className="page">{children}</main>
    </div>
  );
}

export function PublicOverviewPage(): JSX.Element {
  const state = usePublicState();
  const { t } = useI18n();
  const fields = state ? fieldIds(state) : [];

  const played = useMemo(
    () => (state ? gamesForResults(state).filter((match: Match) => match.state === 'FINISHED') : []),
    [state],
  );

  if (!state) return <Shell><PublicLoading /></Shell>;

  return (
    <Shell>
      <PageHeader title={state.tournament?.name ?? t('app.name')} chips={<Badge tone="info">{t('role.spectator')}</Badge>} />
      <div className="grid g2">
        {fields.map((fieldId) => {
          const field = state.fields[fieldId];

          if (!field) return null;
          const match = field.matchId ? state.matches[field.matchId] : null;

          return (
            <Panel key={fieldId} title={field?.name ?? fieldId}>
              {match ? (
                <div className="stack g1">
                  <div className="row g2">
                    <strong>{nameOf(state, match.participantAId)}</strong>
                    <span className="tnum">
                      {match.scoreA} : {match.scoreB}
                    </span>
                    <strong>{nameOf(state, match.participantBId)}</strong>
                  </div>
                  <MatchStateBadge state={match.state} />
                </div>
              ) : (
                <Empty>{t('results.noMatches')}</Empty>
              )}
              <Link to={`/display/${fieldId}`}>{t('nav.display')}</Link>
            </Panel>
          );
        })}
      </div>
      <Panel title={t('nav.results')}>
        {played.length === 0 ? (
          <Empty>{t('results.noMatches')}</Empty>
        ) : (
          <GamesTable state={state} games={played.slice(-8)} />
        )}
      </Panel>
    </Shell>
  );
}

export function PublicDisplayPage({ view }: { view: string }): JSX.Element {
  const state = usePublicState();

  // Keep the top bar (and the four public routes) visible while data loads.
  if (!state) return <Shell><PublicLoading /></Shell>;

  const fields = view === 'both' ? fieldIds(state) : [view];
  const target = view === 'both' ? 'both' : view;
  // The website follows its own setting, never the hall's per-field screens:
  // the host changes the public page from the Display panel, not by moving a
  // projector. `scores` is drawn here; the other screens are drawn by the
  // shared DisplayScreenView.
  const screen = publicDisplayScreenOf(state.settings);
  const message = displayMessageFor(state.settings, target);

  // One host choice, two visitor views: the tabs in this component switch
  // between the standings and the schedule without sending any command.
  if (screen === 'switch') {
    return <PublicStandingsSchedule state={state} fieldIds={fields} />;
  }

  return (
    <div className={cx('disp', fields.length === 1 && 'disp--single')}>
      {screen === 'scores' ? (
        <PublicScoreboards state={state} fieldIds={fields} />
      ) : (
        <DisplayScreenView screen={screen} state={state} message={message} fieldIds={fields} />
      )}
    </div>
  );
}

export function PublicBracketPage(): JSX.Element {
  const state = usePublicState();
  const { t } = useI18n();

  if (!state) return <Shell><PublicLoading /></Shell>;

  return (
    <Shell>
      <PageHeader title={t('nav.bracket')} />
      <BracketView state={state} showToolbar={false} />
    </Shell>
  );
}

export function PublicGamesPage(): JSX.Element {
  const state = usePublicState();
  const { t } = useI18n();
  const games = useMemo(() => (state ? gamesForResults(state) : []), [state]);

  if (!state) return <Shell><PublicLoading /></Shell>;

  return (
    <Shell>
      <PageHeader title={t('nav.games')} />
      <GamesTable state={state} games={games} />
    </Shell>
  );
}

export function PublicResultsPage(): JSX.Element {
  const state = usePublicState();
  const { t } = useI18n();
  const results = useMemo(() => (state ? computeResults(state) : null), [state]);

  if (!state) return <Shell><PublicLoading /></Shell>;

  return (
    <Shell>
      <PageHeader title={t('nav.results')} />
      <Panel title={t('nav.results')}>
        {!results || results.rows.length === 0 ? (
          <Empty>{t('results.noMatches')}</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('results.rank')}</th>
                <th>{t('results.participant')}</th>
                <th>{t('results.won')}</th>
                <th>{t('results.for')}</th>
              </tr>
            </thead>
            <tbody>
              {results.rows.map((row) => (
                <tr key={row.participantId}>
                  <td className="tnum">{row.place}</td>
                  <td>{row.name}</td>
                  <td className="tnum">{row.wins}</td>
                  <td className="tnum">{row.pointsFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </Shell>
  );
}


