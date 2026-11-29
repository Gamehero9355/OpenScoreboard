/**
 * Results and standings.
 *
 * A Radball competition is ranked group by group, so its standings are the
 * official tables -- the generic participant statistics would flatten groups
 * that never meet each other. The same is true of a custom tournament with
 * several groups. Both therefore show one table per group here, alongside the
 * games those tables were played from; a switch hides them when a hall only
 * wants the fixture list. The data is never recomputed on this page -- the
 * tables are server state, so every screen reads the same numbers.
 *
 * Every other format falls through to the generic report below, which is
 * derived from the live bracket and therefore already correct mid-tournament.
 */
import { useMemo, useState } from 'react';
import type { Match, TournamentState } from '../../shared/types';
import { isOneOf } from '../../shared/types';
import { fieldName, isRealMatch, isReopenedByCorrection, logoOf, nameOf, resultTimestamp } from '../../shared/matchUtils';
import { computeResults } from '../../shared/stats';
import { resultsCsv } from '../../shared/exports';
import { useTournamentChoice } from '../lib/tournamentChoice';
import { asTranslate, useI18n } from '../lib/useI18n';
import { competitionProgress, gamesForResults, roundNameLabel, shootoutScore } from '../lib/radball';
import { live } from '../lib/live';
import { navigate } from '../lib/router';
import { downloadBlob, formatDateTime, formatTime } from '../lib/util';
import { Badge, Button, Empty, PageHeader, Panel, Switch } from '../components/primitives';
import { BracketView } from '../components/BracketView';
import { CrestWithName } from '../components/TeamCrest';
import { GamesTable } from '../components/GamesTable';
import { CustomTieBanner } from '../components/CustomTieBanner';
import { TournamentPicker } from '../components/TournamentPicker';
import { RadballStandings } from '../components/RadballStandings';
import { CustomStandings } from '../components/CustomStandings';
import { CustomPlaceTieBanner } from '../components/CustomPlaceTieBanner';
import { EndMatchDialog, ScoreCorrectionDialog } from '../components/dialogs';
import { IconDownload } from '../components/icons';

/** Host control for teams that do not show up but must stay in the draw. */
function AbsentTeamsPanel({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);

  const participants = state.participantOrder
    .map((id) => state.participants[id])
    .filter((participant): participant is NonNullable<typeof participant> => Boolean(participant));

  if (participants.length === 0) return null;

  const setSick = (id: string, sick: boolean) => {
    setBusy(id);

    void live.command('participant.update', { id, sick }).then((result) => {
      setBusy(null);

      if (!result.ok) live.pushToast('error', result.error ?? t('err.generic'));
    });
  };

  return (
    <Panel title={t('results.absentTitle')}>
      <p className="hint">{t('results.absentHint')}</p>
      <div className="stack g1">
        {participants.map((participant) => (
          <div className="between wrap g2" key={participant.id}>
            <CrestWithName logo={participant.logo} name={participant.name} size="sm" />
            <Switch
              checked={participant.sick === true}
              disabled={busy === participant.id}
              onChange={(value) => setSick(participant.id, value)}
              label={t('setup.sick')}
            />
          </div>
        ))}
      </div>
    </Panel>
  );
}

type SortKey = 'place' | 'wins' | 'pointsFor' | 'winRate' | 'name';

/** The values the sort `<select>` offers, for reading the DOM string back. */
const SORT_KEYS = ['place', 'wins', 'pointsFor', 'winRate', 'name'] as const;

function sortKeyOf(value: string): SortKey {
  return isOneOf(SORT_KEYS, value) ? value : 'place';
}

export function ResultsPage() {
  const { snapshot, state, options, choice, setChoice } = useTournamentChoice();
  const { locale, t } = useI18n();
  const [sort, setSort] = useState<SortKey>('place');
  const [showStats, setShowStats] = useState(true);
  const [showGroups, setShowGroups] = useState(true);
  const [showBracket, setShowBracket] = useState(false);
  const [filter, setFilter] = useState('');
  // A played game can still be corrected from its history row. The dialog
  // reopens the match and its own rules block a change once a later game has
  // progressed, so showing the action here is safe for every finished game.
  const [editing, setEditing] = useState<Match | null>(null);

  const results = useMemo(() => (state ? computeResults(state) : null), [state]);
  // The same progress definition the Competition tab uses, so the two headers
  // can never show different numbers for the same tournament.
  const progress = useMemo(() => (state ? competitionProgress(state) : { finished: 0, total: 0 }), [state]);
  // Every game of the competition, in the order the list reads them: the games
  // on a field right now, then the games still waiting to be played, then the
  // games that have been played.
  //
  // `competitionFixtures` itself stays in playing order -- "what do we call
  // next" is answered from it, and that answer has to stay oldest-first or
  // the queue would run backwards.
  const games = useMemo(() => (state ? gamesForResults(state) : []), [state]);

  const history = useMemo(() => {
    if (!state) return [];

    return Object.values(state.matches)
      // A correction reopens a match so its winner can be confirmed again. It
      // is still a played game and must not vanish from the history in between.
      .filter((match) => isRealMatch(match) && (match.state === 'FINISHED' || isReopenedByCorrection(match)))
      .sort((a, b) => resultTimestamp(b) - resultTimestamp(a));
  }, [state]);

  const rows = useMemo(() => {
    if (!results) return [];
    const list = [...results.rows];

    if (filter.trim()) {
      const needle = filter.trim().toLowerCase();

      return list.filter(
        (row) => row.name.toLowerCase().includes(needle) || (row.team ?? '').toLowerCase().includes(needle),
      );
    }

    list.sort((a, b) => {
      switch (sort) {
        case 'wins':
          return b.wins - a.wins || b.pointDifference - a.pointDifference;
        case 'pointsFor':
          return b.pointsFor - a.pointsFor;
        case 'winRate':
          return b.winRate - a.winRate;
        case 'name':
          return a.name.localeCompare(b.name);
        default:
          return (a.place ?? 999) - (b.place ?? 999);
      }
    });

    return list;
  }, [results, sort, filter]);

  if (!state || !results) return <Empty>{t('conn.connecting')}…</Empty>;

  if (!state.tournament) {
    return (
      <div className="empty stack g3" style={{ margin: 'auto' }}>
        <p>{t('results.noneYet')}</p>
        <Button tone="primary" onClick={() => navigate('/setup')}>
          {t('nav.setup')}
        </Button>
      </div>
    );
  }

  const outright = results.status === 'COMPLETED' && results.champion;

  // A Radball competition is only ever ranked group by group. The generic
  // report would merge teams into one ranking that the rules never produce, so
  // a multi-group event gets its own tables below the games. One group needs no
  // split: its table is the whole competition and lives on the Standings tab.
  if (state.radball) {
    return (
      <div className="scroll stack g4">
        <CustomTieBanner />
        <CustomPlaceTieBanner />
        <PageHeader
          title={results.tournamentName}
          chips={
            <Badge tone={outright ? 'done' : 'live'} dot={!outright}>
              {outright ? t('match.finished') : t('match.running')}
            </Badge>
          }
          progress={{ done: progress.finished, total: progress.total, label: t('results.played') }}
          actions={
            state.radball.groupOrder.length > 1 ? (
              <Switch checked={showGroups} onChange={setShowGroups} label={t('results.groupStatistics')} />
            ) : null
          }
        />

        <AbsentTeamsPanel state={state} />

        <Panel title={`${t('results.title')} (${games.length})`} flush>
          <GamesTable state={state} games={games} />
        </Panel>

        {showGroups && state.radball.groupOrder.length > 1 ? <RadballStandings state={state} /> : null}
      </div>
    );
  }

  return (
    <div className="scroll stack g4">
      <CustomTieBanner />
      <CustomPlaceTieBanner />
      <PageHeader
        title={results.tournamentName}
        chips={
          <Badge tone={outright ? 'done' : 'live'} dot={!outright}>
            {outright ? t('match.finished') : t('match.running')}
          </Badge>
        }
        progress={{ done: progress.finished, total: progress.total, label: t('results.played') }}
        actions={
          <>
            <TournamentPicker options={options} value={choice} onChange={setChoice} />
            <Switch checked={showStats} onChange={setShowStats} label={t('results.statistics')} />
            {state.custom && state.custom.groupOrder.length > 1 ? (
              <Switch checked={showGroups} onChange={setShowGroups} label={t('results.groupStatistics')} />
            ) : null}
            <Switch checked={showBracket} onChange={setShowBracket} label={t('results.showBracket')} />
            <Button
              size="sm"
              tone="ghost"
              onClick={() => window.open('/print/results', '_blank', 'noopener')}
              title={t('export.printResults')}
            >
              <IconDownload size={13} /> PDF
            </Button>
            <Button size="sm" tone="ghost" onClick={() => downloadBlob(resultsCsv(state), 'results.csv', 'text/csv;charset=utf-8')}>
              <IconDownload size={13} /> CSV
            </Button>
            <Button size="sm" tone="ghost" onClick={liveRefresh}>
              {t('action.refresh')}
            </Button>
          </>
        }
        facts={[
          { label: t('results.for'), value: <span className="tnum">{results.totalPoints}</span> },
          {
            label: t('setup.step.participants'),
            value: <span className="tnum">{Object.keys(state.participants).length}</span>,
          },
          {
            label: t('results.won'),
            value: <span className="tnum">{results.rows.filter((row) => row.wins > 0).length}</span>,
          },
          { label: t('results.generated'), value: formatDateTime(results.generatedAt, locale) },
        ]}
      />

      <AbsentTeamsPanel state={state} />

      <div className="stack g4">
        {showGroups && state.custom && state.custom.groupOrder.length > 1 ? (
          <CustomStandings state={state} showPlaces={false} />
        ) : null}
        {showStats ? (
          <Panel
            title={t('results.participantStats')}
            flush
            actions={
              <>
                <input
                  className="input input--sm"
                  style={{ width: 180 }}
                  placeholder={t('ph.search')}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  aria-label={t('ph.search')}
                />
                <select
                  className="select"
                  style={{ width: 160 }}
                  value={sort}
                  onChange={(event) => setSort(sortKeyOf(event.target.value))}
                  aria-label={t('results.sortAria')}
                >
                  <option value="place">{t('results.sortPlace')}</option>
                  <option value="wins">{t('results.sortWins')}</option>
                  <option value="pointsFor">{t('results.sortPoints')}</option>
                  <option value="winRate">{t('results.sortWinRate')}</option>
                  <option value="name">{t('results.sortName')}</option>
                </select>
              </>
            }
          >
            <div className="scroll" style={{ maxHeight: '46vh' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{t('results.participant')}</th>
                    <th>{t('results.team')}</th>
                    <th className="num">{t('results.played')}</th>
                    <th className="num">{t('results.won')}</th>
                    <th className="num">{t('results.lost')}</th>
                    <th className="num">{t('results.drawn')}</th>
                    <th className="num">{t('results.for')}</th>
                    <th className="num">{t('results.against')}</th>
                    <th className="num">{t('results.diff')}</th>
                    <th className="num">{t('results.winPct')}</th>
                    <th>{t('results.out')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.participantId}>
                      <td className="num">{row.place}</td>
                      <td>
                        <CrestWithName logo={logoOf(state, row.participantId)} name={row.name} />
                      </td>
                      <td className="dim">{row.team ?? '—'}</td>
                      <td className="num">{row.played}</td>
                      <td className="num">{row.wins}</td>
                      <td className="num">{row.losses}</td>
                      <td className="num">{row.draws}</td>
                      <td className="num">{row.pointsFor}</td>
                      <td className="num">{row.pointsAgainst}</td>
                      <td className="num">{row.pointDifference > 0 ? `+${row.pointDifference}` : row.pointDifference}</td>
                      <td className="num">{row.winRate}%</td>
                      <td className="dim small">{row.place === 1 ? t('results.champion') : (row.eliminatedInRoundName ?? '—')}</td>
                    </tr>
                  ))}
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="empty">
                        {t('results.filterEmpty')}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : null}

        {showBracket ? (
          <Panel title={t('nav.bracket')} flush>
            <div style={{ height: '58vh' }}>
              <BracketView state={state} showToolbar />
            </div>
          </Panel>
        ) : null}

        <Panel title={t('results.matchHistory', { n: history.length })} flush>
          {history.length === 0 ? (
            <Empty>{t('results.noMatches')}</Empty>
          ) : (
            <div className="scroll" style={{ maxHeight: '46vh' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('results.time')}</th>
                    <th>{t('round.round')}</th>
                    <th>{t('results.field')}</th>
                    <th>{t('results.match')}</th>
                    <th className="num">{t('a11y.score')}</th>
                    <th>{t('score.winner')}</th>
                    <th className="num">{t('action.edit')}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((match) => {
                    const reopened = isReopenedByCorrection(match);

                    const shootout = match.shootoutDecision
                      ? { a: match.shootoutDecision.a, b: match.shootoutDecision.b }
                      : match.radball?.shootout?.decided
                        ? {
                            a: shootoutScore(match.radball.shootout).a.hits,
                            b: shootoutScore(match.radball.shootout).b.hits,
                          }
                        : null;

                    const firstHalf = match.halftimeScore;

                    const regulation = match.overtime
                      ? { a: match.overtime.regulationA, b: match.overtime.regulationB }
                      : { a: match.scoreA, b: match.scoreB };

                    const extraTime = match.overtime
                      ? { a: match.scoreA - regulation.a, b: match.scoreB - regulation.b }
                      : null;

                    return (
                      <tr key={match.id}>
                        <td className="mono small">{formatTime(resultTimestamp(match), locale)}</td>
                        <td className="small">
                          {roundNameLabel(match.roundName, asTranslate(t))}
                          {match.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
                        </td>
                        <td className="small dim">{match.fieldId ? fieldName(state, match.fieldId) : '—'}</td>
                        <td>
                          {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                          {nameOf(state, match.participantBId)}
                        </td>
                        <td className="num tnum">
                          {match.overtime ? (
                            <Badge tone="accent" title={t('results.overtimeBadge')}>
                              {t('custom.overtimeShort')}
                            </Badge>
                          ) : null}
                          {shootout ? (
                            <Badge tone="warn" title={t('results.shootoutBadge')}>
                              {t('custom.shootoutShort')}
                            </Badge>
                          ) : null}{' '}
                          {match.scoreA} : {match.scoreB}
                          {firstHalf ? (
                            <span className="results__half" title={t('results.firstHalfScore')}>
                              {' '}
                              ({firstHalf.a} : {firstHalf.b})
                            </span>
                          ) : null}
                          {extraTime ? (
                            <span className="results__half" title={t('results.overtimeScore')}>
                              {' '}
                              ({extraTime.a} : {extraTime.b})
                            </span>
                          ) : null}
                          {shootout ? (
                            <span className="results__half" title={t('results.shootoutScore')}>
                              {' '}
                              ({shootout.a} : {shootout.b})
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {reopened ? (
                            <Badge tone="warn">{t('results.needsFinish')}</Badge>
                          ) : match.winnerId ? (
                            <strong>{nameOf(state, match.winnerId)}</strong>
                          ) : (
                            <span className="dim">{t('score.draw')}</span>
                          )}
                        </td>
                        <td className="num">
                          {snapshot.role === 'admin' ? (
                            <Button size="sm" tone="ghost" onClick={() => setEditing(match)}>
                              {t(reopened ? 'action.finish' : 'action.correct')}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
      {editing ? (
        isReopenedByCorrection(editing) ? (
          <EndMatchDialog match={state.matches[editing.id] ?? editing} onClose={() => setEditing(null)} />
        ) : (
          <ScoreCorrectionDialog match={editing} onClose={() => setEditing(null)} />
        )
      ) : null}
    </div>
  );
}

function liveRefresh(): void {
  live.resync();
}
