/**
 * Every game of the tournament in one sheet, read from the live end backwards:
 * what is happening now, what is still to come, and what has been played.
 *
 * The order comes from the same helper the Results tab uses, so the two views
 * can never disagree about where a game belongs. Splitting it into three
 * labelled blocks makes the whole run readable at a glance -- a single ordered
 * list answers "what is next" well but hides the played games at the bottom of
 * a long scroll on the hall's display.
 */
import { useMemo, useState } from 'react';
import type { Match } from '../../shared/types';
import { isRealMatch, isReopenedByCorrection } from '../../shared/matchUtils';
import { useTournamentChoice } from '../lib/tournamentChoice';
import { useI18n } from '../lib/useI18n';
import { gamesForResults, isOnNow } from '../lib/radball';
import { navigate } from '../lib/router';
import { Badge, Button, Empty, PageHeader, Panel } from '../components/primitives';
import { GamesTable } from '../components/GamesTable';
import { CustomTieBanner } from '../components/CustomTieBanner';
import { TournamentPicker } from '../components/TournamentPicker';
import { CustomPlaceTieBanner } from '../components/CustomPlaceTieBanner';
import { EndMatchDialog, ScoreCorrectionDialog } from '../components/dialogs';

export function GamesPage() {
  const { snapshot, state, options, choice, setChoice } = useTournamentChoice();
  const { t } = useI18n();
  const [editing, setEditing] = useState<Match | null>(null);

  // All hooks stay above the two early returns: a connection loss or a freshly
  // started app must not change the hook order on this screen.
  const games = useMemo(() => (state ? gamesForResults(state) : []), [state]);

  const now = useMemo(
    () => (state ? games.filter((match) => match.state !== 'FINISHED' && isOnNow(state, match)) : []),
    [state, games],
  );

  const played = useMemo(
    () =>
      games.filter(
        (match) => (match.state === 'FINISHED' || isReopenedByCorrection(match)) && isRealMatch(match),
      ),
    [games],
  );

  const upcoming = useMemo(() => {
    const liveIds = new Set(now.map((match) => match.id));

    return games.filter(
      (match) => match.state !== 'FINISHED' && !isReopenedByCorrection(match) && !liveIds.has(match.id),
    );
  }, [games, now]);

  if (!state) return <Empty>{t('conn.connecting')}…</Empty>;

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

  const total = now.length + upcoming.length + played.length;

  return (
    <div className="stack g4">
      <CustomTieBanner />
      <CustomPlaceTieBanner />
      <PageHeader
        title={state.tournament.name}
        chips={
          <Badge tone={now.length > 0 ? 'live' : 'info'} dot={now.length > 0}>
            {now.length > 0 ? t('games.now') : t('games.upcoming')}
          </Badge>
        }
        progress={{ done: played.length, total, label: t('results.played') }}
        actions={<TournamentPicker options={options} value={choice} onChange={setChoice} />}
      />

      <Panel title={`${t('games.now')} (${now.length})`} flush>
        <GamesTable state={state} games={now} maxHeight="28vh" />
      </Panel>

      <Panel title={`${t('games.upcoming')} (${upcoming.length})`} flush>
        <GamesTable state={state} games={upcoming} maxHeight="34vh" />
      </Panel>

      <Panel title={`${t('games.played')} (${played.length})`} flush>
        <GamesTable
          state={state}
          games={played}
          maxHeight="34vh"
          onEdit={snapshot.role === 'admin' ? (match) => setEditing(match) : undefined}
        />
      </Panel>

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
