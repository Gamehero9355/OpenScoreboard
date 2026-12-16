/**
 * Public spectator pages. The site has one menu: the fields that carry a
 * tournament, each naming the tournament that plays on it. A visitor picks a
 * field and then reads that tournament's schedule, results, final places and
 * standings. Every page reads only the public provider and hands the hydrated
 * state to the same presentational components the local spectator pages use.
 * No page renders a control, a form or a command.
 */
import { useEffect, useMemo, useRef, type JSX, type ReactNode } from 'react';
import type { FieldId, Match, TournamentState } from '../../shared/types';
import { isOneOf } from '../../shared/types';
import { fieldDisplayName, logoOf, nameOf, ordinal } from '../../shared/matchUtils';
import { gamesForResults } from '../lib/radball';
import { useLocalStorage } from '../lib/hooks';
import { asTranslate, useI18n } from '../lib/useI18n';
import { Link, useRoute } from '../lib/router';
import { cx } from '../lib/util';
import { Badge, Button, Empty, PageHeader, Panel } from '../components/primitives';
import { DisplayScreenView } from '../components/displayScreens';
import { CrestWithName } from '../components/TeamCrest';
import { GamesTable } from '../components/GamesTable';
import { usePublicClient, usePublicSnapshot } from './PublicTournamentProvider';
import { publicFieldChoices, publicPlaceRows, stateFromPublic, withQuery, type PublicFieldChoice } from './model';
import type { PublicPlace } from '../../shared/publicSync';

function usePublicState(): TournamentState | null {
  const { publicState } = usePublicSnapshot();
  const { selected } = usePublicSelection();

  return useMemo(() => (publicState ? stateFromPublic(publicState, selected) : null), [publicState, selected]);
}

/** The fields the visitor can pick, each with the tournament playing on it. */
function usePublicFieldChoices(): PublicFieldChoice[] {
  const { publicState } = usePublicSnapshot();

  return useMemo(() => (publicState ? publicFieldChoices(publicState) : []), [publicState]);
}

/** The view key of the page the visitor is on, so the shared pages keep one state. */
function usePublicSelection(): { selected: string | null } {
  const choices = usePublicFieldChoices();
  const route = useRoute();
  const second = route.segments[1];

  return useMemo(() => {
    const isFieldPage = route.segments[0] === 'field' || route.segments[0] === 'display';
    const choice = isFieldPage && second ? choices.find((candidate) => candidate.fieldId === second) : undefined;

    return { selected: choice?.viewKey ?? choices[0]?.viewKey ?? null };
  }, [route, choices, second]);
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

/** The whole menu: one chip per field, the tournament's name underneath it. */
function FieldMenu(): JSX.Element | null {
  const choices = usePublicFieldChoices();
  const route = useRoute();
  const { t } = useI18n();

  if (choices.length === 0) return null;

  // The start page shows the first field, so its chip is the current one too.
  const onFieldPage = route.segments[0] === 'field' || route.segments[0] === 'display';
  const activeId = (onFieldPage ? route.segments[1] : undefined) ?? choices[0]?.fieldId;

  return (
    <nav className="fieldnav" aria-label={t('public.fields')}>
      {choices.map((choice) => (
        <Link
          key={choice.fieldId}
          to={withQuery(`/field/${choice.fieldId}`, route.query)}
          className="fieldnav__item"
          aria-current={choice.fieldId === activeId ? 'page' : undefined}
        >
          <span className="fieldnav__field">
            {fieldDisplayName(choice.fieldName, choice.fieldId, asTranslate(t))}
          </span>
          <span className="fieldnav__tournament">{choice.tournamentName}</span>
        </Link>
      ))}
    </nav>
  );
}

function Header(): JSX.Element {
  const state = usePublicState();
  const route = useRoute();
  const { t } = useI18n();

  return (
    <header className="topbar">
      <Link to={withQuery('/', route.query)} className="brand">
        <img className="brand__mark" src="/favicon.svg" alt="" width={26} height={26} />
        <span className="brand__text">
          <span className="brand__title">{state?.settings.tournamentName ?? t('app.name')}</span>
          <span className="brand__sub">{t('role.spectator')}</span>
        </span>
      </Link>
      <FieldMenu />
      <span className="topbar__spacer" />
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

type FieldTab = 'schedule' | 'results' | 'places' | 'standings';

const FIELD_TABS: FieldTab[] = ['schedule', 'results', 'places', 'standings'];

function tabOf(value: string): FieldTab {
  return isOneOf(FIELD_TABS, value) ? value : 'schedule';
}

/** One field's tournament: schedule, results, final places and standings. */
export function PublicFieldPage({ fieldId }: { fieldId: FieldId | null }): JSX.Element {
  const { publicState } = usePublicSnapshot();
  const choices = usePublicFieldChoices();
  const { t } = useI18n();
  const [stored, setStored] = useLocalStorage<string>('tsb.public.field-tab', 'schedule');
  const tab = tabOf(stored);

  const choice = useMemo(
    () => (fieldId ? choices.find((candidate) => candidate.fieldId === fieldId) : choices[0]) ?? null,
    [choices, fieldId],
  );

  const state = useMemo(
    () => (publicState && choice ? stateFromPublic(publicState, choice.viewKey) : null),
    [publicState, choice],
  );

  const played = useMemo(
    () => (state ? gamesForResults(state).filter((match: Match) => match.state === 'FINISHED') : []),
    [state],
  );

  // Switching fields slides the new field's content in from the side it sits
  // on in the menu: later fields enter from the right, earlier ones from the left.
  const fieldIndex = choices.findIndex((candidate) => candidate.fieldId === choice?.fieldId);
  const previousIndex = useRef(fieldIndex);
  const slideLeft = fieldIndex < previousIndex.current;

  useEffect(() => {
    previousIndex.current = fieldIndex;
  }, [fieldIndex]);

  if (!publicState) return <Shell><PublicLoading /></Shell>;

  if (!state || !choice) {
    return (
      <Shell>
        <Empty>{t('public.noFields')}</Empty>
      </Shell>
    );
  }

  return (
    <Shell>
      <div
        key={choice.fieldId}
        className={cx('public-field-slide', slideLeft && 'public-field-slide--left')}
      >
        <PageHeader
          title={fieldDisplayName(choice.fieldName, choice.fieldId, asTranslate(t))}
          chips={
            <>
              <Badge tone="info">{choice.tournamentName}</Badge>
              {choice.live ? <Badge tone="live">{t('conn.live')}</Badge> : null}
            </>
          }
        />

        <div className="segmented public-tabs" role="group" aria-label={t('public.fields')}>
          <button type="button" aria-pressed={tab === 'schedule'} onClick={() => setStored('schedule')}>
            {t('display.screen.results')}
          </button>
          <button type="button" aria-pressed={tab === 'standings'} onClick={() => setStored('standings')}>
            {t('nav.standings')}
          </button>
          <button type="button" aria-pressed={tab === 'results'} onClick={() => setStored('results')}>
            {t('nav.results')}
          </button>
          <button type="button" aria-pressed={tab === 'places'} onClick={() => setStored('places')}>
            {t('custom.finalPlaces')}
          </button>
        </div>

      {tab === 'schedule' ? (
        <div className="dsp dsp--switch">
          <DisplayScreenView screen="results" state={state} />
        </div>
      ) : null}

      {tab === 'results' ? (
        <Panel title={t('nav.results')} flush>
          <GamesTable state={state} games={played} />
        </Panel>
      ) : null}

      {tab === 'places' ? <PublicFinalPlaces state={state} places={choice.places} /> : null}

        {tab === 'standings' ? (
          <div className="dsp dsp--switch">
            <DisplayScreenView screen="standings" state={state} />
          </div>
        ) : null}
      </div>
    </Shell>
  );
}

/** The decided places, from the public projection or, for a knockout, the bracket. */
function PublicFinalPlaces({ state, places }: { state: TournamentState; places: PublicPlace[] }): JSX.Element {
  const { t } = useI18n();
  const rows = useMemo(() => publicPlaceRows(state, places), [places, state]);

  return (
    <Panel title={t('custom.finalPlaces')} flush>
      {rows.length === 0 ? (
        <Empty>{t('custom.notDecided')}</Empty>
      ) : (
        <div className="stack g1 place-list">
          {rows.map((row) => (
            <div key={row.place} className="row g3 between place-list__row">
              <span className="row g2 place-list__team">
                <span className="badge badge--place tnum">{ordinal(row.place)}</span>
                {row.teamId ? (
                  <CrestWithName logo={logoOf(state, row.teamId)} name={nameOf(state, row.teamId)} size="sm" />
                ) : (
                  <span className="faint">{t('radball10.tbd')}</span>
                )}
              </span>
              {row.source ? <span className="tiny faint place-list__source">{row.source}</span> : null}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
