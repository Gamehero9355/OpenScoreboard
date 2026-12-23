/**
 * The score boards on the public spectator site.
 *
 * The local DisplayPage draws these boards itself and hands every other screen
 * to `DisplayScreenView`. The public mirror used to hand *all* screens to
 * `DisplayScreenView`, whose `default` branch draws nothing -- so the default
 * "Scores" choice showed an empty box. This is the public counterpart of the
 * local board grid: the same presentational components, with no controls, no
 * fullscreen button and no wake lock, because a browser tab is not a projector.
 */
import type { JSX } from 'react';
import type { FieldId, Match, TournamentState } from '../../shared/types';
import {
  fieldDisplayName,
  fieldQueue,
  isPlayable,
  isRealMatch,
  nameOf,
  sharedQueue,
} from '../../shared/matchUtils';
import { asTranslate, useI18n } from '../lib/useI18n';
import { cx } from '../lib/util';
import { ClockPhaseLabel, DisplayArena, DisplayRows, MatchClock } from '../components/scoreboard';

/** The next games in this field's queue, after the one on the field. */
const QUEUE_LIMIT = 3;

function nextGamesForField(state: TournamentState, fieldId: FieldId, match: Match | null): Match[] {
  const queue = [...fieldQueue(state, fieldId), ...sharedQueue(state)].filter(isPlayable);
  const at = queue.findIndex((candidate) => candidate.id === match?.id);

  // Show what plays after the current game. When the current game is not in
  // the queue, the queue start is the right answer: it is the next thing to
  // come onto this field after the screen clears.
  return (at >= 0 ? queue.slice(at + 1) : queue).slice(0, QUEUE_LIMIT);
}

function QueueList({
  state,
  fieldId,
  match,
}: {
  state: TournamentState;
  fieldId: FieldId;
  match: Match | null;
}): JSX.Element | null {
  const { t } = useI18n();
  const next = nextGamesForField(state, fieldId, match);

  if (next.length === 0) return null;

  const label = next.length === 1 ? t('queue.upNext') : t('disp.nextGames');

  return (
    <div className="disp-queue" aria-label={label}>
      <span className="disp-queue__label">{label}</span>
      <ul className="disp-queue__list">
        {next.map((candidate) => (
          <li className="disp-queue__item" key={candidate.id}>
            <span className="disp-queue__teams">
              {nameOf(state, candidate.participantAId)} <span className="faint">vs</span>{' '}
              {nameOf(state, candidate.participantBId)}
            </span>
            <span className="disp-queue__round">{candidate.roundName}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PublicScoreboards({
  state,
  fieldIds,
}: {
  state: TournamentState;
  fieldIds: FieldId[];
}): JSX.Element {
  const { t } = useI18n();
  const single = fieldIds.length === 1;

  return (
    <div
      className={cx(
        'disp__grid',
        single && 'disp__grid--single',
        fieldIds.length === 2 && 'disp__grid--split',
        fieldIds.length > 2 && 'disp__grid--many',
      )}
    >
      {fieldIds.map((fieldId) => {
        const field = state.fields[fieldId];
        const match = field?.matchId ? (state.matches[field.matchId] ?? null) : null;
        const label = fieldDisplayName(field?.name, fieldId, asTranslate(t));

        return (
          <section
            className={cx('disp-board', single && 'disp-board--single')}
            key={fieldId}
            aria-label={label}
          >
            <header className="disp-board__head">
              <span className="disp-board__field">{label}</span>
              <span className="disp-board__meta">
                {match ? (
                  <ClockPhaseLabel match={match} />
                ) : (
                  <span className="disp-state disp-state--WAITING">{t('disp.noMatch')}</span>
                )}
              </span>
            </header>

            {match ? (
              single ? (
                <DisplayArena state={state} match={match} />
              ) : (
                <>
                  <DisplayRows state={state} match={match} />
                  <div className="disp-clock">
                    <MatchClock match={match} className="disp-clock__value" />
                    {match.state === 'FINISHED' ? (
                      <span className="disp-clock__label">
                        {t('score.winner')} {match.winnerId ? nameOf(state, match.winnerId) : t('score.draw')}
                      </span>
                    ) : null}
                    {match.state === 'FINISHED' && !isRealMatch(match) ? (
                      <span className="disp-clock__label">{t('disp.noScore')}</span>
                    ) : null}
                  </div>
                </>
              )
            ) : (
              <div className="disp-idle">{t('disp.waiting')}</div>
            )}
            <QueueList state={state} fieldId={fieldId} match={match} />
          </section>
        );
      })}
    </div>
  );
}
