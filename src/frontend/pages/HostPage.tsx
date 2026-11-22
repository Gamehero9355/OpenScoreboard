/**
 * Host dashboard.
 *
 * Layout follows the way a desk works during an event: the two playing fields
 * dominate the middle, the queue and the completed results sit in a fixed side
 * column you can glance at without scrolling, and the machine's own health is a
 * single status line at the bottom.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FieldId, Match, SystemStatus, TournamentState } from '../../shared/types';
import { defaultFieldNames, MAX_FIELDS, MIN_FIELDS } from '../../shared/types';
import {
  fieldDisplayName,
  fieldIds,
  fieldInTournament,
  fieldQueue,
  fieldName,
  hasHomeRosters,
  homeFieldOf,
  isOnField,
  isRealMatch,
  clock,
  matchTitle,
  nameOf,
  sharedQueue,
  stateForField,
  tournamentNameForField,
  waitingReason,
} from '../../shared/matchUtils';
import { live } from '../lib/live';
import { useLive, useLocalStorage, useNow } from '../lib/hooks';
import { asTranslate, useI18n } from '../lib/useI18n';
import { navigate } from '../lib/router';
import { cx, formatTime, relativeTime, tokenHeader } from '../lib/util';
import { resolveAccess } from '../lib/token';
import { Badge, Button, ConnectionBadge, Empty, MatchStateBadge, Panel, SaveIndicator } from '../components/primitives';
import { QrGallery } from '../components/QrPanel';
import { DisplayScreenPicker } from '../components/DisplayScreenPicker';
import { BracketView } from '../components/BracketView';
import { FieldCard } from '../components/FieldCard';
import { CustomStructurePanel } from '../components/CustomStructurePanel';
import {
  AssignMatchDialog,
  EndMatchDialog,
  type EndMatchPanel,
  ManualOverrideDialog,
  ManualScheduleDialog,
  ScoreCorrectionDialog,
  UnassignDialog,
} from '../components/dialogs';
import { IconQr, IconSwap, IconUsers } from '../components/icons';
import { openDecisionMatches } from '../lib/radball';
import { CustomTieBanner } from '../components/CustomTieBanner';
import { CustomPlaceTieBanner } from '../components/CustomPlaceTieBanner';
import { eventLine } from '../lib/eventText';

interface DialogState {
  kind: 'assign' | 'end' | 'correct' | 'override' | 'schedule' | 'unassign' | 'qr' | 'swap';
  fieldId?: FieldId;
  match?: Match | null;
  title?: string;
  panel?: EndMatchPanel;
}

export function HostPage() {
  const snapshot = useLive();
  const { t, locale } = useI18n();
  const { state, role } = snapshot;
  const now = useNow(2000);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [system, setSystem] = useState<SystemStatus | null>(null);
  const [treeFullscreen, setTreeFullscreen] = useState(false);

  const isAdmin = role === 'admin';

  /* ---------------- machine health (admin only) ---------------- */
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;

    const load = async () => {
      try {
        const { token } = resolveAccess();
        const response = await fetch('/api/system', { headers: tokenHeader(token) });

        if (!response.ok) return;
        const body: SystemStatus = await response.json();

        if (!cancelled) setSystem(body);
      } catch {
        /* the status line falls back to WebSocket data */
      }
    };

    void load();
    const id = window.setInterval(load, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [isAdmin]);

  const completed = useMemo(() => (state ? finishedMatches(state) : []), [state]);
  const [storedTab, setStoredTab] = useLocalStorage<string | null>('tsb.host.fieldTab', null);

  // Every hook has to run before the guard below, in the same order on every
  // render: this callback used to sit after the early return, so the first
  // render (no state yet) ran one hook fewer than the second and React tore the
  // whole dashboard down with "rendered fewer hooks than expected" -- a blank
  // screen exactly when the host is opening the app.
  const closeTreeFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setTreeFullscreen(false);
  }, []);

  // Radball: tie / decision guidance right at the top of the desk. Computed
  // once -- the banner needs the list twice (guard and names) -- and before the
  // guard, like every hook in this component.
  const openDecisions = useMemo(() => (state ? openDecisionMatches(state) : []), [state]);

  if (!state) {
    return (
      <div className="empty stack g3" style={{ margin: 'auto' }}>
        <p>{t('conn.connecting')}…</p>
        <p className="hint">
          {snapshot.connection === 'live' ? t('host.loadingState') : t('host.waitingConnection')}
        </p>
      </div>
    );
  }

  // One tab per playing field; the choice survives reloads and follows the
  // tournament when fields are added or removed.
  // Every configured field stays visible, including the ones this tournament
  // does not play on. `fieldIds` only labels where the event is played.
  const ids = fieldIds(state);
  const activeField = storedTab && ids.includes(storedTab) ? storedTab : (ids[0] ?? '1');

  const selectField = (fieldId: FieldId) => {
    setStoredTab(fieldId);
    // A field tab owns its control surface: dialogs scoped to another field
    // close when you leave it, so the other field's match display never
    // lingers over the newly opened field. Global dialogs (QR, swap) stay.
    setDialog((current) => {
      if (!current) return current;

      if (current.kind === 'qr' || current.kind === 'swap') return current;

      if (current.kind === 'assign' || current.kind === 'unassign') {
        return current.fieldId === fieldId ? current : null;
      }

      const matchField = current.match?.fieldId ?? null;

      if (!matchField) return current;

      return matchField === fieldId ? current : null;
    });
  };

  const closeDialog = () => setDialog(null);

  /* ---------------- the tree, full screen ---------------- */
  const openTreeFullscreen = () => {
    setTreeFullscreen(true);
    // Has to run in the click's own task; the browser rejects the request when
    // it comes later. A refusal is not fatal: the overlay is fixed to the
    // viewport anyway, so the tree still fills the window.
    const root = document.documentElement;

    if (root.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
  };

  // One click puts a match on a field -- the queue rows are the fastest path
  // during a live event, so they never open a dialog.
  const assign = async (matchId: string, fieldId: FieldId) => {
    const result = await live.command('match.assign', { matchId, fieldId });

    if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
  };

  // Fields are created and removed right where they are listed. The engine
  // refuses to drop one that still has a match, so a failed change says so.
  const changeFields = async (names: string[]) => {
    const result = await live.command('settings.update', { patch: { fieldNames: names } });

    if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
  };

  const addField = () => {
    const names = state.settings.fieldNames;

    if (names.length >= MAX_FIELDS) return;
    const defaults = defaultFieldNames(names.length + 1);

    void changeFields([...names, defaults[names.length] ?? `Field ${names.length + 1}`]);
  };

  const removeField = () => {
    const names = state.settings.fieldNames;

    if (names.length <= MIN_FIELDS) return;
    // Field ids are the 1-based positions of `fieldNames`. Removing the last
    // entry ignored which field the host had selected and deleted the wrong one.
    const index = Number(activeField) - 1;

    if (!Number.isInteger(index) || index < 0 || index >= names.length) return;
    void changeFields(names.filter((_, position) => position !== index));
  };

  return (
    <>
      {!state.tournament ? (
        <p className="banner banner--info">
          <IconUsers size={15} />
          <span className="grow">
            {t('host.noTournamentBanner')}
          </span>
          <Button size="sm" tone="primary" onClick={() => navigate('/setup')}>
            {t('setup.title')}
          </Button>
          <Button size="sm" disabled={!isAdmin} onClick={() => void live.commandLoud('system.demo', {}, 'error')}>
            {t('setup.demo')}
          </Button>
        </p>
      ) : null}

      {/* Radball: tie / decision guidance right at the top of the desk. */}
      {state.radball && openDecisions.length > 0 ? (
        <p className="banner banner--warn">
          <strong>{t('radball.tieTitle')}</strong>
          <span className="grow small">
            {openDecisions
              .map((match) => `${nameOf(state, match.participantAId)} vs ${nameOf(state, match.participantBId)}`)
              .join(' · ')}{' '}
            {t('host.decisionHint')}
          </span>
          <Button size="sm" onClick={() => navigate('/radball')}>
            {t('nav.radball')}
          </Button>
        </p>
      ) : null}

      <CustomTieBanner />
      <CustomPlaceTieBanner />

      <div className="shell">
        <div className="shell__main">
          <FieldTabs state={state} ids={ids} active={activeField} now={now} onSelect={selectField} />
          <FieldCard
            // Remount on a field change (so the scoring log, the operator QR
            // and the queue scroll reset), but keep the key distinct from the
            // queue panel's below: two siblings sharing one key make React
            // duplicate children instead of unmounting them, which stacked the
            // previous field's card on the dashboard after a tab switch.
            key={`field-card-${activeField}`}
            state={stateForField(state, activeField)}
            fieldId={activeField}
            controlLink={snapshot.links.find((link) => link.purpose === `field-${activeField}`) ?? null}
            displayLink={snapshot.links.find((link) => link.purpose === `display-${activeField}`) ?? null}
            onAssign={(id) => setDialog({ kind: 'assign', fieldId: id })}
            onEndMatch={(match, panel) => setDialog({ kind: 'end', match, panel })}
            onCorrect={(match) => setDialog({ kind: 'correct', match })}
            onOverride={(match) => setDialog({ kind: 'override', match })}
            onUnassign={(id, title) => setDialog({ kind: 'unassign', fieldId: id, title })}
          />

          {/* One queue, for the field you have open: its own matches first,
              then the pairings either field may host. Another field's matches
              are never listed here -- switch tabs to see those. */}
          <QueuePanel
            key={`field-queue-${activeField}`}
            state={stateForField(state, activeField)}
            fieldId={activeField}
            isAdmin={isAdmin}
            onAssign={assign}
          />

          {/* The manual schedule is a list the host typed, so the dashboard
              gives it back as a list: every fixture, editable, in the order it
              will be played. Nothing else in the app needs this because every
              other format derives its fixtures from the draw. */}
          {isManualSchedule(state) ? (
            <SchedulePanel
              state={state}
              isAdmin={isAdmin}
              onEdit={(match) => setDialog({ kind: 'schedule', match })}
              onAdd={() => setDialog({ kind: 'schedule', match: null })}
            />
          ) : isCustomTournament(state) ? (
            /* The custom tournament's structure was authored in the wizard, so
               the desk reads it back instead of offering edits: groups, rounds,
               and the places the placement games have decided. */
            <CustomStructurePanel state={state} isAdmin={isAdmin} />
          ) : null}

          <Panel
            className="panel--fill"
            title={t('host.tournamentTree')}
            flush
            actions={
              <>
                <Button size="sm" tone="ghost" onClick={openTreeFullscreen} title={t('host.fullscreenTree')}>
                  {t('a11y.fullscreen')}
                </Button>
                {state.radball ? (
                  <Button
                    size="sm"
                    tone="ghost"
                    disabled={!isAdmin}
                    onClick={() => void live.commandLoud('radball.qualify', {})}
                    title={t('host.qualifyHint')}
                  >
                    {t('round.qualification')}
                  </Button>
                ) : isCustomTournament(state) ? null : isManualSchedule(state) ? (
                  /* No "replace" for a manual schedule: there is no draw to
                     re-roll, and regenerating a bracket here would throw away
                     every fixture the host typed. Adding one is the equivalent
                     action, and it lives in the schedule panel and here. */
                  <Button
                    size="sm"
                    tone="primary"
                    disabled={!isAdmin}
                    onClick={() => setDialog({ kind: 'schedule', match: null })}
                    title={t('host.scheduleAddHint')}
                  >
                    {t('setup.scheduleAdd')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    tone="ghost"
                    disabled={!isAdmin}
                    onClick={() => void live.commandLoud('bracket.generate', { seeded: true, thirdPlaceMatch: state.tournament?.thirdPlaceMatch ?? true })}
                    title={t('host.regenerateHint')}
                  >
                    {t('action.replace')}
                  </Button>
                )}
              </>
            }
          >
            {/* One tree for every format. A Radball competition is a real
                knockout of winners rounds, so it renders the same tree here;
                the groups, tables and shootout board live on /radball. */}
            <BracketView
              state={state}
              showToolbar={false}
              // The tree follows the open tab: no other field's match stays
              // highlighted or centered when you switch fields.
              currentMatchId={state.fields[activeField]?.matchId ?? null}
            />
          </Panel>
        </div>

        <aside className="shell__side">
          <NextMatchPanel state={stateForField(state, activeField)} fieldId={activeField} isAdmin={isAdmin} onAssign={assign} />

          {/* The field's display, switched from the desk. The console edits
              the screen of the field the host has open -- the tab at the top of
              the page already says which one that is -- and offers every field
              at once as the only other choice. The pictures say what a screen
              looks like, so a tap cannot land on the wrong picture either. */}
          <Panel title={t('display.title')}>
            <DisplayScreenPicker fieldIds={ids} activeField={activeField} />
          </Panel>

          <Panel
            title={`${t('field.count')} (${fieldIds(state).length})`}
            actions={
              <>
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={!isAdmin || fieldIds(state).length >= MAX_FIELDS}
                  onClick={addField}
                  title={t('action.add')}
                >
                  + {t('action.add')}
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={!isAdmin || fieldIds(state).length <= MIN_FIELDS}
                  onClick={removeField}
                  title={t('host.removeField')}
                >
                  − {t('action.remove')}
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={!isAdmin}
                  onClick={() => {
                    const ids = fieldIds(state);

                    if (ids.length === 2) void live.commandLoud('match.swapFields');
                    else setDialog({ kind: 'swap' });
                  }}
                  title={t('dialog.swapHint')}
                >
                  <IconSwap size={12} /> {t('action.swap')}
                </Button>
              </>
            }
            flush
          >
            <div className="compact-list host-fields-list">
              {fieldIds(state).map((fieldId) => {
                const view = stateForField(state, fieldId);
                const field = view.fields[fieldId];
                const match = field.matchId ? view.matches[field.matchId] : null;

                return (
                  <button
                    type="button"
                    className={cx('host-field-row', fieldId === activeField && 'host-field-row--active')}
                    key={fieldId}
                    onClick={() => selectField(fieldId)}
                    title={t('host.controlField', { field: fieldDisplayName(field.name, fieldId, asTranslate(t)) })}
                  >
                    <span className="host-field-row__head">
                      <span className="host-field-row__name">{fieldDisplayName(field.name, fieldId, asTranslate(t))}</span>
                      {(() => {
                        const tournament = tournamentNameForField(state, fieldId);

                        if (tournament) {
                          return (
                            <Badge tone="info" title={t('host.fieldTournamentHint')}>
                              {tournament}
                            </Badge>
                          );
                        }

                        return fieldInTournament(state, fieldId) ? null : (
                          <Badge tone="neutral">{t('host.fieldNotUsed')}</Badge>
                        );
                      })()}
                      {match ? <MatchStateBadge state={match.state} /> : null}
                    </span>
                    <span className="host-field-row__match">
                      <span className={cx('host-field-row__teams', !match && 'faint')}>
                        {match ? (
                          <>
                            {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                            {nameOf(state, match.participantBId)}
                          </>
                        ) : (
                          t('field.free')
                        )}
                      </span>
                      {match ? (
                        <span className="host-field-row__score tnum">
                          <strong>{match.scoreA}</strong> : <strong>{match.scoreB}</strong>
                        </span>
                      ) : null}
                    </span>
                    {field.controlledBy ? (
                      <span className="host-field-row__operator" title={t('host.operatorAttached')}>
                        <span className="dot dot--live" aria-hidden="true" />
                        <span className="host-field-row__operator-name">{field.controlledBy}</span>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="panel__foot">
              <Button size="sm" tone="primary" disabled={!isAdmin} onClick={() => void live.commandLoud('match.autoAssign')}>
                {t('action.autoAssign')}
              </Button>
              <Button size="sm" tone="ghost" onClick={() => setDialog({ kind: 'qr' })}>
                <IconQr size={12} /> {t('dialog.qr')}
              </Button>
            </div>
          </Panel>

          <Panel title={`${t('field.completed')} (${completed.length})`} flush>
            {completed.length === 0 ? (
              <Empty>{t('host.noFinishedMatch')}</Empty>
            ) : (
              <div className="compact-list scroll" style={{ maxHeight: '28vh' }}>
                {completed.slice(0, 30).map((match) => (
                  <div className="compact-list__row" key={match.id}>
                    <span className="tiny faint nowrap mono">{formatTime(match.finishedAt ?? match.startedAt ?? 0)}</span>
                    <span className="grow nowrap">
                      {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                      {nameOf(state, match.participantBId)}
                    </span>
                    <span className="small tnum">
                      {match.scoreA} : {match.scoreB}
                    </span>
                    <span className="small nowrap">
                      {match.winnerId ? (
                        <strong>{nameOf(state, match.winnerId)}</strong>
                      ) : (
                        <span className="faint">{t('score.draw')}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title={t('field.activity')} flush>
            {state.events.length === 0 ? (
              <Empty>{t('host.noEvents')}</Empty>
            ) : (
              <div className="compact-list scroll" style={{ maxHeight: '30vh' }}>
                {[...state.events].reverse().slice(0, 60).map((event) => (
                  <div className="compact-list__row" key={event.seq}>
                    <span className="tiny faint mono nowrap">{formatTime(event.ts)}</span>
                    {/* The server writes English and sends the key with it, so the
                        feed reads in the language of whoever is looking at it. */}
                    <span className="grow">{eventLine(event)}</span>
                    {/* `fieldName` is null-safe: events outlive the fields they
                        name, and a removed field must not take the desk down. */}
                    <span className="tiny faint nowrap">
                      {event.fieldId ? fieldName(state, event.fieldId) : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </aside>
      </div>

      <div className="statusbar">
        <span className="statusbar__group">
          <ConnectionBadge />
          <SaveIndicator lastSaveAt={system?.lastSaveAt ?? null} pending={snapshot.pending} />
          <span className="statusbar__item tiny">
            <span className={cx('dot', system?.databaseOk === false && 'dot--error', system?.databaseOk && 'dot--live')} />
            {system ? system.database : t('diag.database')}
          </span>
          <span className="statusbar__item tiny">
            <span className="dot dot--live" />
            {system ? `${system.clients} ${t('diag.clients')}` : t('diag.clients')}
          </span>
        </span>
        <span className="statusbar__group">
          <span className="statusbar__item tiny faint">
            {t('diag.updated', { x: relativeTime(state.updatedAt, now, locale) })}
          </span>
        </span>
      </div>

      {treeFullscreen ? (
        <TreeFullscreen
          state={state}
          currentMatchId={state.fields[activeField]?.matchId ?? null}
          onClose={closeTreeFullscreen}
        />
      ) : null}

      {/* Field-scoped dialogs refuse to render once their field is gone
          (removed on another device mid-dialog); the dialog state itself is
          left alone so nothing reappears half-closed. */}
      {dialog?.kind === 'assign' && dialog.fieldId && state.fields[dialog.fieldId] ? (
        <AssignMatchDialog state={state} fieldId={dialog.fieldId} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'end' && dialog.match ? (
        <EndMatchDialog match={dialog.match} onClose={closeDialog} initialPanel={dialog.panel} />
      ) : null}
      {dialog?.kind === 'correct' && dialog.match ? (
        <ScoreCorrectionDialog match={dialog.match} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'override' && dialog.match ? (
        <ManualOverrideDialog match={dialog.match} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'schedule' ? (
        <ManualScheduleDialog match={dialog.match ?? null} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'unassign' && dialog.fieldId ? (
        <UnassignDialog
          fieldId={dialog.fieldId}
          matchTitle={dialog.title ?? t('host.currentMatch')}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'swap' ? (
        <SwapFieldsDialog state={state} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === 'qr' ? (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <div className="modal modal--wide" role="dialog" aria-modal="true" aria-label={t('dialog.qr')}>
            <header className="modal__head">
              <h2 className="modal__title">{t('dialog.qr')}</h2>
              <Button tone="ghost" size="sm" onClick={closeDialog}>
                {t('action.close')}
              </Button>
            </header>
            <div className="modal__body">
              <p className="hint">
                {t('host.qrHint')}
              </p>
              <QrGallery links={snapshot.links.filter((link) => !link.purpose.startsWith('field-'))} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * The dashboard's tournament tree, full screen.
 *
 * Literally the same BracketView the panel under the fields shows, with its
 * toolbar (zoom, follow, follow-the-live-match) and the browser's own fullscreen
 * so it can go straight on the projector. Leaving fullscreen -- the Close
 * button, Escape, or the browser's own exit -- closes the overlay too, so the
 * dashboard is never stranded behind a layer the user thinks has gone.
 */
function TreeFullscreen({
  state,
  currentMatchId,
  onClose,
}: {
  state: TournamentState;
  currentMatchId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    // The browser leaves fullscreen on its own (F11, Esc, the window manager);
    // the overlay has to go with it.
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) onClose();
    };

    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [onClose]);

  return (
    <div className="tree-fullscreen" role="dialog" aria-modal="true" aria-label={t('host.tournamentTree')}>
      <Panel
        className="panel--fill"
        title={t('host.tournamentTree')}
        flush
        actions={
          <Button size="sm" tone="ghost" onClick={onClose}>
            {t('action.close')}
          </Button>
        }
      >
        <BracketView state={state} currentMatchId={currentMatchId} />
      </Panel>
    </div>
  );
}

/** True for the one format whose fixtures the host typed by hand. */
function isManualSchedule(state: TournamentState): boolean {
  return state.tournament?.format === 'manual-schedule';
}

function isCustomTournament(state: TournamentState): boolean {
  return state.tournament?.format === 'custom-tournament';
}

/**
 * Every fixture of a manual schedule, in the order the host will play them.
 *
 * This is the edit surface the format promises: the tree shows the same matches
 * as a picture, but a picture cannot be edited. Each row names the two teams,
 * the round it belongs to and where it sits, and opens the dialog the wizard's
 * builder uses -- so a host who forgot a pairing at half past nine adds it here
 * rather than recreating the event.
 */
function SchedulePanel({
  state,
  isAdmin,
  onEdit,
  onAdd,
}: {
  state: TournamentState;
  isAdmin: boolean;
  onEdit: (match: Match) => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();

  // The host's own queue order, not the tree's: this list is meant to be read
  // top to bottom as "what is coming next".
  const matches = useMemo(
    () => state.matchOrder.map((id) => state.matches[id]).filter((match): match is Match => Boolean(match)),
    [state],
  );

  const played = matches.filter((match) => match.state === 'FINISHED').length;

  return (
    <Panel
      title={`${t('setup.scheduleReview')} (${matches.length})`}
      flush
      actions={
        isAdmin ? (
          <Button size="sm" tone="primary" onClick={onAdd} title={t('host.scheduleAddHint')}>
            {t('setup.scheduleAdd')}
          </Button>
        ) : null
      }
    >
      {matches.length === 0 ? (
        <Empty>{t('setup.scheduleEmpty')}</Empty>
      ) : (
        <div className="compact-list scroll" style={{ maxHeight: '28vh' }}>
          {matches.map((match) => {
            const field = match.fieldId ? state.fields[match.fieldId] : null;

            return (
              <button
                type="button"
                key={match.id}
                className={cx('compact-list__row', 'compact-list__row--pick')}
                disabled={!isAdmin}
                onClick={() => onEdit(match)}
              >
                <span className="tiny faint nowrap">{match.roundName}</span>
                <span className="grow nowrap">
                  {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                  {nameOf(state, match.participantBId)}
                </span>
                <span className="tiny faint nowrap">
                  {match.fieldId
                    ? fieldDisplayName(field?.name, match.fieldId, asTranslate(t))
                    : t('setup.scheduleFieldAny')}
                </span>
                <MatchStateBadge state={match.state} />
              </button>
            );
          })}
        </div>
      )}
      {matches.length > 0 ? (
        <div className="panel__foot">
          <span className="small faint">
            {t('host.scheduleProgress', { played, total: matches.length })}
          </span>
        </div>
      ) : null}
    </Panel>
  );
}

/**
 * The queue of the field you have open.
 *
 * It lists that field's own matches first, then -- under their own heading --
 * the pairings either field may host: the final, the bronze match and anything
 * that mixes two rosters. Another field's matches are never listed, so what is
 * under Field 1 is Field 1's queue and cannot be played from Field 2's tab.
 *
 * For a manual schedule the same question -- "what is coming up?" -- is answered
 * by the schedule panel above, which is the host's own fixture list rather than
 * a field's view of it.
 */
export function QueuePanel({
  state,
  fieldId,
  isAdmin,
  onAssign,
  embedded = false,
}: {
  state: TournamentState;
  fieldId: FieldId;
  isAdmin: boolean;
  onAssign: (matchId: string, fieldId: FieldId) => void;
  /** The operator page folds the queue into one field panel instead of its own. */
  embedded?: boolean;
}) {
  const own = useMemo(() => fieldQueue(state, fieldId), [state, fieldId]);
  const shared = useMemo(() => sharedQueue(state), [state]);
  const { t } = useI18n();
  // Without field rosters the fields split the draw instead, which the panel
  // says out loud so the queue never looks empty for no reason.
  const fieldName = fieldDisplayName(state.fields[fieldId]?.name, fieldId, asTranslate(t));
  const rosterless = !hasHomeRosters(state);

  const shownOwn = own.slice(0, 24);
  const shownShared = shared.slice(0, Math.max(0, 24 - shownOwn.length));
  const shown = shownOwn.length + shownShared.length;
  const total = own.length + shared.length;

  // The match behind the one on this field is the queue's next action. Marking
  // it here means the operator can see what to prepare without counting rows.
  const playingId = state.fields[fieldId]?.matchId ?? null;
  const playingIndex = [...own, ...shared].findIndex((match) => match.id === playingId);
  const upNextId = playingIndex >= 0 ? ([...own, ...shared][playingIndex + 1]?.id ?? null) : null;

  const body = (
    <>
      {embedded ? <p className="display-zone__label">{t('field.queue')} ({total})</p> : null}
      {total === 0 ? (
        <Empty>{t('host.emptyQueue', { field: fieldName })}</Empty>
      ) : (
        <>
          <div className="queue scroll" style={{ maxHeight: '30vh' }}>
            {shownOwn.map((match, index) => (
              <QueueRow
                key={match.id}
                state={state}
                match={match}
                index={index}
                isAdmin={isAdmin}
                fieldId={fieldId}
                onAssign={onAssign}
                upNext={match.id === upNextId}
              />
            ))}
            {shared.length > 0 ? (
              <div
                className="list-divider"
                title={t('host.sharedHint')}
              >
                <span>
                  {t('field.shared')} ({shared.length})
                </span>
              </div>
            ) : null}
            {shownShared.map((match, index) => (
              <QueueRow
                key={match.id}
                state={state}
                match={match}
                index={shownOwn.length + index}
                isAdmin={isAdmin}
                fieldId={fieldId}
                onAssign={onAssign}
                upNext={match.id === upNextId}
              />
            ))}
          </div>
          {rosterless ? (
            <p className="hint" style={{ padding: 'var(--space-3) var(--space-4) 0' }}>
              {t('host.rosterlessHint', { field: fieldName })}
            </p>
          ) : null}
          {total > shown ? (
            <p className="hint" style={{ padding: '0 var(--space-4) var(--space-3)' }}>
              {t('host.moreInQueue', { n: total - shown })}
            </p>
          ) : null}
        </>
      )}
    </>
  );

  if (embedded) return body;

  return (
    <Panel title={`${fieldName} · ${t('field.queue')} (${total})`} flush>
      {body}
    </Panel>
  );
}

/** The next actionable fixture stays beside the field controls on wide desks. */
function NextMatchPanel({
  state,
  fieldId,
  isAdmin,
  onAssign,
}: {
  state: TournamentState;
  fieldId: FieldId;
  isAdmin: boolean;
  onAssign: (matchId: string, fieldId: FieldId) => void;
}) {
  const { t } = useI18n();
  const fieldLabel = fieldDisplayName(state.fields[fieldId]?.name, fieldId, asTranslate(t));
  const queue = [...fieldQueue(state, fieldId), ...sharedQueue(state)];

  const next = queue.find(
    (match) => match.state === 'READY' && !match.fieldId,
  );

  return (
    <Panel title={`${fieldLabel} · ${t('op.nextAvailable')}`} className="next-match">
      {next ? (
        <div className="stack g2">
          <strong>{matchTitle(state, next)}</strong>
          <span className="tiny faint">
            {next.roundName}
            {next.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
          </span>
          <div className="between">
            <MatchStateBadge state={next.state} />
            {isAdmin ? (
              <Button
                size="sm"
                onClick={() => onAssign(next.id, fieldId)}
                title={t('host.assignMatchTo', { match: matchTitle(state, next), field: fieldLabel })}
              >
                {t('field.assignTo', { field: fieldLabel })}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <Empty>{queue.length > 0 ? t('op.nothingReady') : t('host.emptyQueue', { field: fieldLabel })}</Empty>
      )}
    </Panel>
  );
}

function QueueRow({
  state,
  match,
  index,
  isAdmin,
  fieldId,
  onAssign,
  upNext = false,
}: {
  state: TournamentState;
  match: Match;
  index: number;
  isAdmin: boolean;
  /** The field whose queue is being shown: the only one this row can assign to. */
  fieldId: FieldId;
  onAssign: (matchId: string, fieldId: FieldId) => void;
  /** The fixture straight after the one currently on this field. */
  upNext?: boolean;
}) {
  const { t } = useI18n();
  const reason = waitingReason(state, match, asTranslate(t));
  const playable = Boolean(match.participantAId && match.participantBId);
  // "either field" describes where a match *may* go. Once it is on a field it is
  // that field's, and saying both things in one row is how the host ends up
  // unsure which field is actually running it.
  const placed = isOnField(state, match);
  const shared = homeFieldOf(state, match) === null && !placed;

  return (
    <div
      className={cx(
        'queue__item',
        match.state === 'READY' && 'queue__item--ready',
        placed && 'queue__item--current',
        upNext && 'queue__item--next',
      )}
    >
      <span className="queue__index">{index + 1}</span>
      <div className="queue__match">
        <div className="queue__players">{matchTitle(state, match)}</div>
        <div className="queue__label">
          {match.roundName}
          {match.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
          {placed && match.fieldId !== null
            ? t('host.onField', { field: state.fields[match.fieldId].name })
            : shared
              ? ` · ${t('field.shared')}`
              : ''}
          {reason ? ` · ${reason}` : ''}
        </div>
      </div>
      <div className="queue__actions">
        {upNext ? <Badge tone="warn">{t('queue.upNext')}</Badge> : null}
        {!upNext || match.state !== 'READY' ? <MatchStateBadge state={match.state} /> : null}
        {isAdmin && playable && !match.fieldId ? (
          <Button
            size="sm"
            onClick={() => onAssign(match.id, fieldId)}
            title={t('host.assignMatchTo', { match: matchTitle(state, match), field: state.fields[fieldId].name })}
          >
            {t('field.assignTo', { field: state.fields[fieldId].name })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * One tab per playing field. Hidden for single-field tournaments. Each tab
 * carries the live score and state so the desk sees every field at a glance
 * and opens one for full control.
 */
function FieldTabs({
  state,
  ids,
  active,
  now,
  onSelect,
}: {
  state: TournamentState;
  ids: FieldId[];
  active: FieldId;
  now: number;
  onSelect: (fieldId: FieldId) => void;
}) {
  const { t } = useI18n();

  if (ids.length <= 1) return null;

  const move = (direction: 1 | -1) => {
    const index = Math.max(0, ids.indexOf(active));
    onSelect(ids[(index + direction + ids.length) % ids.length]);
  };

  return (
    <div
      className="field-tabs"
      role="tablist"
      aria-label={t('field.count')}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      {ids.map((fieldId) => {
        const view = stateForField(state, fieldId);
        const field = view.fields[fieldId];
        const match = field?.matchId ? view.matches[field.matchId] ?? null : null;
        const selected = fieldId === active;
        const tournament = tournamentNameForField(state, fieldId);
        const notUsed = !tournament && !fieldInTournament(state, fieldId);

        // The whole box carries the state, not just its little badge: a running
        // field reads green at a glance, a stopped one amber, an idle one dashed.
        const tone = !match
          ? 'idle'
          : match.state === 'RUNNING'
            ? 'running'
            : match.state === 'PAUSED' || match.state === 'HALFTIME'
              ? 'paused'
              : match.state === 'FINISHED' || match.state === 'CANCELLED'
                ? 'done'
                : 'ready';

        return (
          <button
            key={fieldId}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={cx('field-tabs__tab', `field-tabs__tab--${tone}`, selected && 'field-tabs__tab--active')}
            onClick={() => onSelect(fieldId)}
            title={`Control ${fieldDisplayName(field?.name, fieldId, asTranslate(t))}`}
          >
            <span className="field-tabs__head">
              <span className="field-tabs__name">{fieldDisplayName(field?.name, fieldId, asTranslate(t))}</span>
              {match ? <MatchStateBadge state={match.state} /> : <Badge>{t('field.free')}</Badge>}
            </span>
            <span className="field-tabs__match">
              {match ? (
                <>
                  <span className="field-tabs__team">{nameOf(state, match.participantAId)}</span>
                  <span className="field-tabs__vs">vs</span>
                  <span className="field-tabs__team">{nameOf(state, match.participantBId)}</span>
                </>
              ) : (
                <span className="field-tabs__team field-tabs__team--empty">{t('op.noMatchAssigned')}</span>
              )}
            </span>
            {match ? (
              <span className="field-tabs__foot">
                <span className="field-tabs__score tnum">
                  <strong>{match.scoreA}</strong>
                  <span className="field-tabs__sep">:</span>
                  <strong>{match.scoreB}</strong>
                </span>
                <span className="field-tabs__clock tnum">{clock(match.timer, now)}</span>
              </span>
            ) : null}
            {tournament || notUsed || field?.controlledBy ? (
              <span className="field-tabs__context">
                {tournament ? (
                  <Badge tone="info" title={t('host.fieldTournamentHint')}>
                    {tournament}
                  </Badge>
                ) : null}
                {notUsed ? <Badge tone="neutral">{t('host.fieldNotUsed')}</Badge> : null}
                {field?.controlledBy ? (
                  <span
                    className="field-tabs__operator"
                    title={t('host.controlledBy', { who: field.controlledBy })}
                  >
                    <span className="dot dot--live" aria-hidden="true" />
                    <span className="field-tabs__operator-name">{field.controlledBy}</span>
                  </span>
                ) : null}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Pick two fields and trade the matches sitting on them. */
function SwapFieldsDialog({ state, onClose }: { state: TournamentState; onClose: () => void }) {
  const ids = fieldIds(state);
  const [a, setA] = useState(ids[0] ?? '1');
  const [b, setB] = useState(ids[1] ?? '2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();

  const submit = async () => {
    if (a === b) {
      setError(t('host.pickTwoFields'));

      return;
    }

    setBusy(true);
    const result = await live.command('match.swapFields', { fieldA: a, fieldB: b });
    setBusy(false);

    if (result.ok) onClose();
    else setError(result.error ?? t('err.generic'));
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={t('dialog.swap')}>
        <header className="modal__head">
          <h2 className="modal__title">{t('dialog.swap')}</h2>
          <Button tone="ghost" size="sm" onClick={onClose}>
            {t('action.close')}
          </Button>
        </header>
        <div className="modal__body stack g3">
          <div className="grid-2">
            <label className="field-row">
              <span className="label">{t('field.label', { n: a })}</span>
              <select className="select" value={a} onChange={(event) => setA(event.target.value)}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {state.fields[id].name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-row">
              <span className="label">{t('field.label', { n: b })}</span>
              <select className="select" value={b} onChange={(event) => setB(event.target.value)}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {state.fields[id].name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="hint">{t('host.swapRunningHint')}</p>
          {error ? <p className="banner banner--error" style={{ borderRadius: 'var(--radius)' }}>{error}</p> : null}
          <div className="btn-row">
            <Button tone="primary" onClick={submit} busy={busy}>
              {t('action.swap')}
            </Button>
            <Button tone="ghost" onClick={onClose}>
              {t('action.cancel')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Selectors                                                          */
/* ------------------------------------------------------------------ */

function finishedMatches(state: TournamentState): Match[] {
  return Object.values(state.matches)
    .filter((match) => match.state === 'FINISHED' && isRealMatch(match))
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
}
