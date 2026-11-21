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
import type { FieldId, TournamentState } from '../../shared/types';
import { fieldDisplayName, isRealMatch, nameOf } from '../../shared/matchUtils';
import { asTranslate, useI18n } from '../lib/useI18n';
import { cx } from '../lib/util';
import { useMatchStateLabel } from '../components/primitives';
import { clockCaption, DisplayArena, DisplayRows, MatchClock } from '../components/scoreboard';

export function PublicScoreboards({
  state,
  fieldIds,
}: {
  state: TournamentState;
  fieldIds: FieldId[];
}): JSX.Element {
  const { t } = useI18n();
  const stateLabel = useMatchStateLabel();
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
          <section className="disp-board" key={fieldId} aria-label={label}>
            <header className="disp-board__head">
              <span className="disp-board__field">{label}</span>
              <span className="disp-board__meta">
                {match ? (
                  <>
                    <span className="disp-board__round">
                      {match.roundName} · {t('dialog.matchLabel', { n: match.position + 1 })}
                      {match.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
                    </span>
                    <span className={cx('disp-state', `disp-state--${match.state}`)}>{stateLabel(match.state)}</span>
                  </>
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
                    <span className="disp-clock__label">{clockCaption(match, t)}</span>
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
          </section>
        );
      })}
    </div>
  );
}
