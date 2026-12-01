/**
 * The display screen switcher.
 *
 * Every playing field owns a TV page (`/display/1`, ...) and the host can put
 * any of its screens on it. This used to be a native <select>: a closed
 * dropdown that hid every option behind a click, and -- worse for the person
 * standing at the desk -- a label in faint 12px capitals naming the field that
 * was about to be changed, with the possible screens reduced to unfamiliar
 * names behind that dropdown.
 *
 * Now every option is on the table, and the two questions the host actually
 * has are kept apart:
 *
 *  1. **Which field?** The dashboard already answers this: the tab at the top
 *     of the page is the field the host is on, so the console edits that
 *     field's screen and says so. The only other choice is *all fields* --
 *     one command per field, the move a host makes when the hall pauses for
 *     the presentation and again when it starts.
 *  2. **Which screen?** A grid of tiles, each carrying a wireframe of what it
 *     looks like on the projector plus its name.
 *
 * Both used to be the same kind of square button in one three-column grid, so
 * the panel read as a box of nine squares and nobody could tell which row
 * changed the field and which changed the picture. The field is a row of round
 * pills now, the screen a grid of picture tiles, each with its own label, and
 * the line between them says what is on the wall right now -- so "what is up
 * there" and "what I am about to put there" can never be mistaken for one
 * another.
 */
import { useState } from 'react';
import type { CommandPayload } from '../../shared/commands';
import type { ClockStyle, DisplayScreen, FieldId, PublicDisplayScreen } from '../../shared/types';
import { isString } from '../../shared/types';
import {
  CLOCK_STYLES,
  DISPLAY_SCREENS,
  INFO_SCREENS,
  INFOS_TARGET,
  PUBLIC_DISPLAY_SCREENS,
  displayMessageFor,
  displayScreenFor,
  infosScreenFor,
  screenAtBreak,
} from '../../shared/types';
import { fieldDisplayName } from '../../shared/matchUtils';
import { useLive } from '../lib/hooks';
import { live } from '../lib/live';
import { asTranslate, useI18n } from '../lib/useI18n';
import type { MessageKey } from '../lib/i18n';
import { cx } from '../lib/util';
import { Button } from './primitives';
import { ScreenPreview } from './displayPreview';
import {
  displayFieldChoice,
  displayStatusFor,
  displayTargetFor,
  type DisplayEditTarget,
  type DisplayTarget,
} from '../lib/displayConsole';

/** The name of every screen, in the app's own words. */
export const DISPLAY_SCREEN_KEY: Record<PublicDisplayScreen, MessageKey> = {
  scores: 'display.screen.scores',
  pause: 'display.screen.pause',
  logo: 'display.screen.logo',
  clock: 'display.screen.clock',
  standings: 'display.screen.standings',
  results: 'display.screen.results',
  rotation: 'display.screen.rotation',
  switch: 'display.screen.switch',
};

/** The name of every clock style, for the dropdown under the clock tile. */
export const CLOCK_STYLE_KEY: Record<ClockStyle, MessageKey> = {
  classic: 'display.clockStyle.classic',
  digital: 'display.clockStyle.digital',
  analog: 'display.clockStyle.analog',
};

/** The screens that carry the host's own line of text. */
const MESSAGE_SCREENS: DisplayScreen[] = ['pause', 'logo'];

export function DisplayScreenPicker({
  fieldIds,
  activeField,
  density = 'rail',
  showPublicWebsite = true,
}: {
  /** The field screens this picker edits. The host passes every field, an operator its own. */
  fieldIds: FieldId[];
  /**
   * The field the host has open on the dashboard. The console edits this
   * field's screen: the dashboard's own tab already says which field this is,
   * so the console does not ask the question a second time.
   */
  activeField?: FieldId;
  /**
   * `rail` is the host's narrow side column (three tiles a row), `sheet` the
   * operator's phone in one hand (two tiles a row, so the labels stay large).
   */
  density?: 'rail' | 'sheet';
  /**
   * The public mirror is a desk decision. The host page offers it; a field
   * operator changes only what their own display shows, so the operator page
   * hides the whole section even when an admin happens to be logged in there.
   */
  showPublicWebsite?: boolean;
}) {
  const snapshot = useLive();
  const { t } = useI18n();
  const settings = snapshot.state?.settings;
  const canControl = snapshot.role === 'admin' || snapshot.role === 'operator';

  // A field operator may only switch their own field's screen, and the server
  // refuses anything else -- so the picker must not offer it in the first
  // place.
  const scoped = snapshot.role === 'operator' && snapshot.tokenScope ? [snapshot.tokenScope] : fieldIds;
  const isAdmin = snapshot.role === 'admin';

  // The field the console edits is the one the host has open, and "all fields"
  // is on offer only to the host and only when there is more than one field.
  const choice = displayFieldChoice(scoped, activeField, isAdmin);
  const allAllowed = choice.allAllowed;

  // The host's other choice: every field at once. It does not follow the host
  // to the next field. A tap on a screen tile has to change the field the
  // host is on -- "every field" is a deliberate step, not a mode that follows
  // the tab around, or a tap meant for one field would quietly change both.
  const [showAll, setShowAll] = useState(false);
  // The Infos wall is a display of its own, not one field's screen: picking it
  // leaves the field scope without a screen to edit and explains the wall
  // instead. It is a choice in the same row, because it answers the same
  // question -- which wall am I looking at -- with one more wall.
  const [showInfos, setShowInfos] = useState(false);
  const [shownField, setShownField] = useState<FieldId>(choice.field);

  if (shownField !== choice.field) {
    setShownField(choice.field);
    setShowAll(false);
    setShowInfos(false);
  }

  const fieldTarget: DisplayTarget = displayTargetFor(choice.field, showAll, allAllowed);

  // The Infos wall is a display of its own, so it is a target of its own: its
  // picture is stored beside the fields' in `displayScreens`, under `infos`.
  const target: DisplayEditTarget = showInfos ? INFOS_TARGET : fieldTarget;

  const messageOf = (id: DisplayEditTarget): string =>
    settings ? (displayMessageFor(settings, id) ?? '') : '';

  /**
   * The screen a display is *set* to -- what the wall goes back to when the
   * break ends. The Infos wall has no break of its own; its setting is exactly
   * the picture it shows.
   */
  const settingOf = (id: DisplayEditTarget): DisplayScreen =>
    id === INFOS_TARGET ? infosScreenFor(settings) : settings ? displayScreenFor(settings, id) : 'scores';

  /**
   * The screen a field's wall is *showing* right now.
   *
   * The wall puts the pause notice up while its match is at the break, so the
   * console has to say the same thing: the lit tile is the picture on the
   * screen, not the setting behind it. Everywhere else the two are the same
   * picture -- the break is the one moment they would differ, and it is
   * exactly the moment the host needs to see it.
   */
  const wallScreenOf = (id: FieldId): DisplayScreen => {
    const matchId = snapshot.state?.fields[id]?.matchId;
    const match = matchId ? snapshot.state?.matches[matchId] : null;

    return screenAtBreak(settingOf(id), match?.state);
  };

  // What is on the wall right now, for the target that is open. The fields
  // disagreeing is the one case in which no screen is current -- and it has to
  // be said out loud rather than guessed from a tile that happens to be lit.
  //
  // The rule reads the wall, not the setting, so a field that is at its break
  // shows the pause notice here as well as on the projector: the host sees
  // the switch the moment it happens.
  const status = showInfos ? null : displayStatusFor(fieldTarget, scoped, wallScreenOf);

  // The wall's own setting is what is up there: it never takes a break, so the
  // two pictures the field console has to reconcile are one and the same.
  const currentScreen: DisplayScreen | null =
    status === null ? infosScreenFor(settings) : status.kind === 'mixed' ? null : status.screen;

  // A typed message is a draft: it belongs to the target it was typed for and
  // survives the deltas that arrive while it is being written.
  const messages = scoped.map(messageOf);
  const sharedMessage = messages.length > 0 && messages.every((m) => m === messages[0]) ? messages[0] : '';
  const savedMessage = target === 'all' ? sharedMessage : messageOf(target);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const message = drafts[target] ?? savedMessage;

  const nameOf = (id: FieldId): string =>
    fieldDisplayName(snapshot.state?.fields[id]?.name, id, asTranslate(t));

  /**
   * Put a screen on one field, or on every field at once.
   *
   * "All displays" is one command per field, so the results are collected and
   * a refusal is said out loud. A silently dropped command would leave the
   * host looking at a screen that did not move, with nothing to explain it.
   *
   * The screen is either one for every field or one per field -- the second
   * for the message, which belongs to the screen a field is *set* to and not
   * to the picture the wall happens to be showing.
   */
  const applyScreen = async (
    next: DisplayScreen | ((id: DisplayEditTarget) => DisplayScreen),
    text?: string | null,
  ) => {
    if (!canControl) return;
    const targets: DisplayEditTarget[] = target === 'all' ? scoped : [target];

    const results = await Promise.all(
      targets.map((id) => {
        const payload: CommandPayload = {
          screen: isString(next) ? next : next(id),
          target: id,
        };

        if (text !== undefined) payload.message = text;

        return live.command('display.setScreen', payload);
      }),
    );

    const refused = results.find((result) => !result.ok);

    if (refused) live.pushToast('warn', refused.error ?? t('err.generic'));
  };

  const chooseScreen = (next: DisplayScreen) => {
    // The picture already on the wall is not a choice. Sending it would write
    // the break's pause notice into the setting behind it, and the field would
    // still be on the pause screen after the second half started.
    if (next === currentScreen) return;
    void applyScreen(next);
  };

  const saveMessage = () => {
    // The message belongs to a screen. If the fields disagree there is no
    // single screen to write it onto, and the message row is not even on
    // screen then -- but the guard keeps a stray save from resetting every
    // field's picture to the board.
    if (currentScreen === null) return;
    const trimmed = message.trim();
    // The screen the field is set to, not the one the wall is showing: at the
    // break the wall is on the pause notice, and writing that into the setting
    // would leave the field on the pause screen after the second half starts.
    void applyScreen(settingOf, trimmed || null);
    setDrafts((prev) => {
      if (!(target in prev)) return prev;
      const next = { ...prev };
      delete next[target];

      return next;
    });
  };

  const carriesMessage = currentScreen !== null && MESSAGE_SCREENS.includes(currentScreen);
  const previewWidth = density === 'sheet' ? 76 : 46;

  /**
   * The line that answers "what is up there right now?".
   *
   * It sits between the two selectors on purpose: it belongs to the field
   * that is open, and it is what tells the host which picture the lit tile
   * means -- the one on the wall, not the one being chosen.
   */
  const statusLine = (() => {
    // The Infos wall is a display of its own; there is no field to name.
    if (showInfos) {
      return (
        <span className="display-status__line">
          {t('display.infosWall')}{' '}
          <strong>{t(DISPLAY_SCREEN_KEY[currentScreen ?? 'rotation'])}</strong>
        </span>
      );
    }

    if (!status) return null;

    if (status.kind === 'field') {
      return (
        <span className="display-status__line">
          {t('display.nowShowing', { field: nameOf(status.fieldId) })}{' '}
          <strong>{t(DISPLAY_SCREEN_KEY[status.screen])}</strong>
        </span>
      );
    }

    if (status.kind === 'all') {
      return (
        <span className="display-status__line">
          {t('display.allShowing')}{' '}
          <strong>{t(DISPLAY_SCREEN_KEY[status.screen])}</strong>
        </span>
      );
    }

    // The fields disagree: say so, and say which is which.
    return (
      <>
        <span className="display-status__line">{t('display.mixedShowing')}</span>
        <span className="display-status__fields">
          {status.fields.map((entry) => (
            <span key={entry.fieldId}>
              <span className="faint">{nameOf(entry.fieldId)}</span>{' '}
              <strong>{t(DISPLAY_SCREEN_KEY[entry.screen])}</strong>
            </span>
          ))}
        </span>
      </>
    );
  })();

  return (
    <div className="stack display-console">
      {/* Which field. The dashboard's own tab already says which field the
          host is on, so the console edits that one and offers only the other
          thing a host needs: every field at once. A field operator has one
          field and no business with the others, so it gets no row at all. */}
      {allAllowed ? (
        <div className="display-zone">
          <p className="display-zone__label">{t('display.fieldLabel')}</p>
          <div className="display-fields" role="group" aria-label={t('display.chooseField')}>
            <button
              type="button"
              className="display-field"
              aria-pressed={target !== 'all' && !showInfos}
              disabled={!canControl}
              onClick={() => {
                setShowAll(false);
                setShowInfos(false);
              }}
              title={nameOf(choice.field)}
            >
              <span className="nowrap">{nameOf(choice.field)}</span>
            </button>
            <button
              type="button"
              className="display-field"
              aria-pressed={target === 'all' && !showInfos}
              disabled={!canControl}
              onClick={() => {
                setShowAll(true);
                setShowInfos(false);
              }}
              title={t('display.allFields')}
            >
              <span className="nowrap">{t('display.allFields')}</span>
            </button>
            {/* The information wall: its own page, beside the field pages. */}
            <button
              type="button"
              className="display-field"
              aria-pressed={showInfos}
              disabled={!canControl}
              onClick={() => {
                setShowAll(false);
                setShowInfos(true);
              }}
              title={t('display.infos')}
            >
              <span className="nowrap">{t('display.infos')}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* The public website has its own display. It sits beside "All fields"
          on purpose: that row switches the hall's TVs, this one switches what
          a spectator at home sees. Keeping them in the same panel means the
          host thinks about "what the screens show" in one place, but they are
          different settings and one never moves the other. Field operators do
          not publish to the venue's public page, so they never see this row. */}
      {isAdmin && showPublicWebsite ? (
        <div className="display-zone">
          <p className="display-zone__label">{t('display.websiteLabel')}</p>
          <select
            className="input input--sm"
            value={settings?.publicDisplayScreen ?? 'scores'}
            disabled={!canControl}
            aria-label={t('display.websiteChoose')}
            onChange={(event) => {
              void live.command('display.setPublicScreen', { screen: event.target.value }).then((result) => {
                if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
              });
            }}
          >
            {PUBLIC_DISPLAY_SCREENS.map((screen) => (
              <option key={screen} value={screen}>
                {t(DISPLAY_SCREEN_KEY[screen])}
              </option>
            ))}
          </select>
          <p className="hint">{t('display.websiteHint')}</p>
        </div>
      ) : null}

      {/* What is on the wall for the field that is open. */}
      <p className="display-status" role="status">
        {statusLine}
      </p>

      {/* Which screen. One tile per screen, each with a wireframe of what it
          looks like on the projector; the lit one is what the display shows
          right now. The Infos wall offers the same pictures as a field except
          the board and the pause notice -- it carries no score and takes no
          break -- so its tiles are that shorter list. */}
      <div className="display-zone">
        <p className="display-zone__label">{t('display.screenLabel')}</p>
        <div
          className={cx('display-grid', density === 'sheet' && 'display-grid--sheet')}
          role="group"
          aria-label={t('display.chooseScreen')}
        >
          {(showInfos ? INFO_SCREENS : DISPLAY_SCREENS).map((value) => {
            const active = currentScreen === value;

            return (
              <button
                key={value}
                type="button"
                className="display-tile"
                aria-pressed={active}
                disabled={!canControl}
                onClick={() => chooseScreen(value)}
              >
                <ScreenPreview screen={value} width={previewWidth} />
                <span className="display-tile__label">{t(DISPLAY_SCREEN_KEY[value])}</span>
              </button>
            );
          })}
        </div>
        {showInfos ? (
          <>
            <p className="hint">{t('display.infosHint')}</p>
            <div className="row g2 wrap">
              <Button
                size="sm"
                tone="ghost"
                onClick={() => window.open('/display/infos', '_blank', 'noopener')}
              >
                {t('display.openInfos')}
              </Button>
            </div>
          </>
        ) : null}
      </div>

      {carriesMessage ? (
        <form
          className="row g2"
          onSubmit={(event) => {
            event.preventDefault();
            saveMessage();
          }}
        >
          <input
            className="input input--sm grow"
            value={message}
            maxLength={160}
            disabled={!canControl}
            placeholder={t('display.messagePlaceholder')}
            aria-label={t('display.messageLabel')}
            onChange={(event) => {
              const value = event.target.value;
              setDrafts((prev) => ({ ...prev, [target]: value }));
            }}
            onBlur={saveMessage}
          />
          <Button size="sm" tone="ghost" type="submit" disabled={!canControl}>
            {t('display.setMessage')}
          </Button>
        </form>
      ) : null}

      {/* The clock screen comes in three looks. The choice belongs to the
          setting (like the screen itself), so the wall keeps the style across
          reconnects, and it is a hall-wide one: both fields' clock screens
          read the same value. A field operator may change it just like the
          screen it belongs to; the command carries that permission. */}
      {currentScreen === 'clock' ? (
        <div className="row g2 wrap" style={{ alignItems: 'center' }}>
          <label className="label" htmlFor="display-clock-style">
            {t('display.clockStyleLabel')}
          </label>
          <select
            id="display-clock-style"
            className="input input--sm"
            value={settings?.clockStyle ?? 'classic'}
            disabled={!canControl}
            onChange={(event) => {
              void live.command('display.setClockStyle', { style: event.target.value }).then((result) => {
                if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
              });
            }}
          >
            {CLOCK_STYLES.map((style) => (
              <option key={style} value={style}>
                {t(CLOCK_STYLE_KEY[style])}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}
