/**
 * Every game as one score sheet: number, round, fixture and result.
 *
 * Shared by the Results tab and the all-games tab, so a game reads the same in
 * both places. The score and the live state live inside the fixture cell rather
 * than in columns of their own: a results table stretched across a projector
 * gives every pixel of slack to its widest column, so a separate score column
 * drifted half a screen away from the two teams it belonged to.
 */
import { useMemo, type ReactNode } from 'react';
import type { Match, TournamentState } from '../../shared/types';
import { isReopenedByCorrection, logoOf, nameOf } from '../../shared/matchUtils';
import { competitionFixtures, roundNameLabel } from '../lib/radball';
import { asTranslate, useI18n } from '../lib/useI18n';
import { formatTime } from '../lib/util';
import { Button, Empty, MatchStateBadge } from './primitives';
import { CrestWithName } from './TeamCrest';

export function GamesTable({
  state,
  games,
  maxHeight = '46vh',
  onEdit,
}: {
  state: TournamentState;
  games: Match[];
  maxHeight?: string;
  /** When given, played games get a correction button in the last column. */
  onEdit?: (match: Match) => void;
}) {
  const { locale, t } = useI18n();

  // One map instead of a full fixture-list rebuild per row: `competitionFixtures`
  // sorts every match, so calling it inside the row loop was O(n²) per render.
  const gameNumber = useMemo(() => {
    const numbers = new Map<string, number>();

    competitionFixtures(state).forEach((m, index) => numbers.set(m.id, index + 1));

    return numbers;
  }, [state]);

  if (games.length === 0) return <Empty>{t('results.noMatches')}</Empty>;

  return (
    <div className="scroll" style={{ maxHeight }}>
      <table className="table rb-games">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>{t('round.round')}</th>
            <th>{t('results.game')}</th>
            <th className="num">{t('results.time')}</th>
            {onEdit ? <th className="num">{t('action.edit')}</th> : null}
          </tr>
        </thead>
        <tbody>
          {games.map((match) => {
            // A game that was played has a result, even a goalless one: a
            // finished 0:0 is a draw that happened, while an unplayed fixture
            // says so with its state badge -- printing 0 : 0 for it would read
            // as a goalless draw that never happened.
            const started = match.scoreA > 0 || match.scoreB > 0 || match.state === 'FINISHED';
            const halftime = match.halftimeScore;
            // The game's number in the order it is played, not its row on this
            // screen: a fixture keeps the number it was given when the draw was
            // made, whatever order the surrounding list is shown in.
            const number = gameNumber.get(match.id) ?? 0;

            return (
              <tr key={match.id}>
                <td className="num faint tnum">{number}</td>
                <td className="small dim nowrap">{roundNameLabel(match.roundName, asTranslate(t))}</td>
                <td>
                  <span className="rb-games__line">
                    <span className="rb-games__fixture">
                      {fixtureSide(state, match, match.participantAId)}
                      <span className="rb-games__vs">vs</span>
                      {fixtureSide(state, match, match.participantBId)}
                    </span>
                    <span className="rb-games__score">
                      {started ? (
                        <>
                          {match.scoreA} : {match.scoreB}
                          {halftime ? (
                            <span className="rb-games__half" title={t('results.halftimeScore')}>
                              {' '}
                              ({halftime.a} : {halftime.b})
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </span>
                    {match.state === 'FINISHED' ? null : <MatchStateBadge state={match.state} />}
                    {match.radball?.kind === 'decision' ? <span className="rb-tag">{t('round.decision')}</span> : null}
                    {match.radball?.shootout ? <span className="rb-tag rb-tag--shootout">{t('radball.shootout')}</span> : null}
                  </span>
                </td>
                <td className="num mono small faint nowrap">
                  {match.finishedAt ? formatTime(match.finishedAt, locale) : '—'}
                </td>
                {onEdit ? (
                  <td className="num">
                    {match.state === 'FINISHED' ? (
                      <Button size="sm" tone="ghost" onClick={() => onEdit(match)}>
                        {t(isReopenedByCorrection(match) ? 'action.finish' : 'action.correct')}
                      </Button>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One side of a fixture. The winner is the only name that gets weight. */
function fixtureSide(state: TournamentState, match: Match, id: string | null): ReactNode {
  const name = nameOf(state, id);

  return (
    <CrestWithName
      logo={logoOf(state, id)}
      name={match.winnerId !== null && match.winnerId === id ? <strong>{name}</strong> : name}
    />
  );
}
