/**
 * Spectator display.
 *
 * Opened on a TV, a projector or a second monitor. No controls, no navigation,
 * no scrolling: the numbers are as large as the screen allows and the clock
 * ticks locally from the server's anchor so a hundred screens cost one message,
 * not a hundred.
 */
import type { CSSProperties } from 'react';
import { fieldDisplayName, fieldIds, isRealMatch, nameOf, stateForField } from '../../shared/matchUtils';
import {
  INFOS_TARGET,
  displayFontScaleFor,
  displayMessageFor,
  displayScreenFor,
  infosScreenFor,
  screenAtBreak,
} from '../../shared/types';
import { useLive, useLocalStorage, useWakeLock } from '../lib/hooks';
import { asTranslate, useI18n } from '../lib/useI18n';
import { cx } from '../lib/util';
import { ClockPhaseLabel, DisplayArena, DisplayRows, MatchClock } from '../components/scoreboard';
import { DisplayScreenView, InfosScreen, InfosScoresScreen } from '../components/displayScreens';

export function DisplayPage({ view }: { view: string }) {
  const snapshot = useLive();
  const { t } = useI18n();
  const state = snapshot.state;
  // Kept as a read-only preference: a screen inverted by an older build stays
  // inverted. There is no on-screen switch any more -- the display is a TV,
  // not a control surface.
  const [invert] = useLocalStorage('tsb.disp.invert', false);
  useWakeLock(true);

  /**
   * The Infos wall (`/display/infos`).
   *
   * A display of its own, beside the field pages and the combined one, but tied
   * to no playing field. Its picture is chosen in the console from the combined
   * score board and the informational screens, and it keeps that choice in
   * `displayScreens.infos`; with no choice it takes turns through the four info
   * screens.
   */
  if (view === 'infos') {
    const screen = state ? infosScreenFor(state.settings) : 'rotation';
    const message = state ? displayMessageFor(state.settings, INFOS_TARGET) : null;

    return (
      <div
        className={cx(
          'disp',
          'disp--single',
          invert && 'disp--invert',
          !state?.tournament && 'disp--idle',
        )}
      >
        {state ? (
          <div className="disp__stage">
            {screen === 'rotation' ? (
              <InfosScreen state={state} message={message} />
            ) : screen === 'scores' ? (
              <InfosScoresScreen state={state} />
            ) : (
              <DisplayScreenView screen={screen} state={state} message={message} fieldIds={[]} />
            )}
          </div>
        ) : (
          <div className="disp-idle">{t('disp.waiting')}</div>
        )}
      </div>
    );
  }

  const available = state ? fieldIds(state) : [];
  const fields = view === 'both' ? available : [view];
  /**
   * Which screen is up. Each field display (`/display/1`, ...) follows its own
   * per-field value and falls back to the hall-wide one, so Field 1 can show
   * the game while Field 2 shows the clock or the standings. The combined
   * display (`/display`) follows the hall-wide value. The host and the field
   * operators switch them from their dashboards, and they arrive here as
   * ordinary settings state, so a projector that reconnects lands on the right
   * screen. An older snapshot without the field reads as the score board.
   */
  const target = view === 'both' ? 'both' : view;
  const screen = state?.settings ? displayScreenFor(state.settings, target) : 'scores';
  const screenMessage = state?.settings ? displayMessageFor(state.settings, target) : null;

  /**
   * A pause puts the pause notice on the field's own screen.
   *
   * The match stops at its break between the halves, or because the operator
   * paused a running half. Either way the hall has to be told that the game
   * stopped, so the field's screen says PAUSE while the match is paused. Only
   * while it is showing the score board, though: a screen the host put there
   * on purpose (the wall clock, the crest, the tables) keeps that picture.
   *
   * The board comes back by itself when the match resumes or the second half
   * starts, because the screen was never changed -- only what is drawn on it.
   *
   * The combined display shows every field at once and therefore never takes
   * one field's break onto the whole wall: the other field may still be
   * playing.
   */
  const fieldMatch =
    view === 'both' || !state
      ? null
      : (() => {
          const s = stateForField(state, view);
          const id = s.fields[view]?.matchId;

          return id ? s.matches[id] ?? null : null;
        })();

  const shownScreen = view === 'both' ? screen : screenAtBreak(screen, fieldMatch?.state);
  const boardVisible = shownScreen === 'scores';

  // Each field's display follows that field's own text size, with the
  // hall-wide value as the fallback. On the combined display the variable is
  // set per board instead, so Field 1 can be larger than Field 2 on one wall.
  const fieldScaleStyle = (fieldId: string): CSSProperties & { '--dsp-font-scale': string } => ({
    '--dsp-font-scale': String(displayFontScaleFor(state?.settings, fieldId) / 100),
  });

  return (
    <div
      className={cx(
        'disp',
        view !== 'both' && 'disp--single',
        invert && 'disp--invert',
        !state?.tournament && 'disp--idle',
      )}
      style={view === 'both' ? undefined : fieldScaleStyle(view)}
    >
      {!boardVisible ? (
        <div className="disp__stage">
          {state ? (
            <DisplayScreenView
              screen={shownScreen}
              state={state}
              message={screenMessage}
              // The pause screen prints the table of the game that is stopping:
              // this display's own field, or every field on the combined one.
              fieldIds={fields}
            />
          ) : (
            <div className="disp-idle">{t('disp.waiting')}</div>
          )}
        </div>
      ) : (
      <div
        className={cx(
          'disp__grid',
          view !== 'both' && 'disp__grid--single',
          view === 'both' && fields.length <= 1 && 'disp__grid--two',
          fields.length === 2 && 'disp__grid--split',
          fields.length > 2 && 'disp__grid--many',
        )}
      >
        {fields.map((fieldId) => {
          // Each field can be playing a different tournament. Read its own run
          // so a TV on Field 1 still shows that game while the desk focuses 3.
          const boardState = state ? stateForField(state, fieldId) : null;
          const field = boardState?.fields[fieldId];
          const match = field?.matchId ? boardState?.matches[field.matchId] ?? null : null;

          return (
            <section
              className={cx('disp-board', view !== 'both' && 'disp-board--single')}
              key={fieldId}
              style={fieldScaleStyle(fieldId)}
              aria-label={fieldDisplayName(field?.name, fieldId, asTranslate(t))}
            >
              <header className="disp-board__head">
                <span className="disp-board__field">{fieldDisplayName(field?.name, fieldId, asTranslate(t))}</span>
                <span className="disp-board__meta">
                  {match ? (
                    <ClockPhaseLabel match={match} />
                  ) : (
                    <span className="disp-state disp-state--WAITING">{t('disp.noMatch')}</span>
                  )}
                </span>
              </header>

              {boardState && match ? (
                view === 'both' ? (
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
                  <DisplayArena state={boardState} match={match} />
                )
              ) : (
                <div className="disp-idle">{t('disp.waiting')}</div>
              )}
            </section>
          );
        })}
      </div>
      )}
    </div>
  );
}
