/**
 * Field operator screen.
 *
 * Designed for a phone in one hand: two score cards, one clock and the essential
 * transport controls. Nothing else competes for attention, every target is at
 * least 44px, and the page cannot be scrolled accidentally during a match.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CommandPayload } from '../../shared/commands';
import type { FieldId, Match } from '../../shared/types';
import { fieldDisplayName, homeFieldOf, nameOf, stateForField } from '../../shared/matchUtils';
import { live } from '../lib/live';
import { useHotkeys, useLive, useWakeLock } from '../lib/hooks';
import { rememberPin } from '../lib/token';
import { asTranslate, useI18n } from '../lib/useI18n';
import { formatTime } from '../lib/util';
import { Badge, Button, ConnectionBadge, Panel } from '../components/primitives';
import {
  AssignMatchDialog,
  EndMatchDialog,
  type EndMatchPanel,
  ManualOverrideDialog,
  ScoreCorrectionDialog,
  UnassignDialog,
} from '../components/dialogs';
import { DisplayScreenPicker } from '../components/DisplayScreenPicker';
import { FieldCard } from '../components/FieldCard';
import { FieldGroupTable } from '../components/FieldGroupTable';
import { IconLock } from '../components/icons';
import { QueuePanel } from './HostPage';
import {
  createHalfEndDedupe,
  halfEndDueInMs,
  halfEndRunKey,
  halfEndSoundKey,
  playHalfEndSound,
  primeHalfEndSound,
} from '../lib/halfEndSound';
import { serverNow } from '../lib/serverClock';

type Overlay = { matchId: string; winner: 'A' | 'B' | null } | null;

type DialogState =
  | { kind: 'end'; match: Match; panel?: EndMatchPanel }
  | { kind: 'assign' }
  | { kind: 'correct'; match: Match }
  | { kind: 'override'; match: Match }
  | { kind: 'unassign'; fieldId: FieldId; title: string }
  | null;

export function OperatorPage({ fieldId }: { fieldId: FieldId }) {
  const snapshot = useLive();
  const { t } = useI18n();
  // This phone shows the tournament playing on its own field, which may not be
  // the one the desk currently has in focus.
  const state = snapshot.state ? stateForField(snapshot.state, fieldId) : null;
  const [dialog, setDialog] = useState<DialogState>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const field = state?.fields[fieldId] ?? null;
  const match = field?.matchId ? state?.matches[field.matchId] ?? null : null;
  const canControl = snapshot.role === 'admin' || snapshot.role === 'operator';

  // Browsers refuse sound until the page has been touched. The first real tap
  // on this phone unlocks later horns, which arrive from a background effect.
  useEffect(() => {
    const unlock = () => {
      primeHalfEndSound();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };

    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // The horn marks the end of a half, never the final whistle. Two engine
  // events say it: the break starting (halftime) and a half's clock running
  // out. Reading the audit log catches halves ended here or on another device.
  const halfEndEvents = useMemo(
    () =>
      (snapshot.state?.events ?? []).filter(
        (event) =>
          event.fieldId === fieldId &&
          (event.type === 'MATCH_HALFTIME' ||
            (event.type === 'TIMER_UPDATED' && event.text?.key === 'event.matchTimeUp')),
      ),
    [snapshot.state, fieldId],
  );

  const lastHalfEndSeqRef = useRef(0);

  const seenStateRef = useRef(false);

  const playedHalvesRef = useRef(createHalfEndDedupe());
  const seenTimerRef = useRef<{ matchId: string | null; period: number; anchorAt: number | null; running: boolean } | null>(null);

  const timerRunning = match?.timer.running ?? false;
  const timerAnchorAt = match?.timer.anchorAt ?? null;
  const timerElapsedMs = match?.timer.elapsedMs ?? 0;
  const timerPeriodStart = match?.timer.periodStartElapsedMs ?? 0;
  const timerPeriodDuration = match?.timer.periodDurationSec ?? 0;
  const timerPeriod = match?.timer.period ?? 1;
  const timerMode = match?.timer.mode ?? 'down';
  const timerExpired = match?.timer.expired ?? false;
  const matchId = match?.id ?? null;

  useEffect(() => {
    // The first snapshot is the baseline: halves that ended before this page
    // opened must stay quiet. A fresh tournament has no earlier half events, so
    // the first live whistle still has seq > baseline once the page is connected.
    const currentState = snapshot.state;

    if (!currentState) return;

    if (!seenStateRef.current) {
      seenStateRef.current = true;
      lastHalfEndSeqRef.current = halfEndEvents.reduce((max, event) => Math.max(max, event.seq), 0);

      return;
    }

    const latest = halfEndEvents.reduce((max, event) => Math.max(max, event.seq), 0);
    const previous = lastHalfEndSeqRef.current;

    lastHalfEndSeqRef.current = latest;

    if (latest <= previous) return;

    for (const event of halfEndEvents.filter((row) => row.seq > previous)) {
      const key = halfEndSoundKey(event, currentState, fieldId);

      if (!key) continue;

      // The first half's clock can run out before the host calls halftime;
      // both events describe the same whistle, so sound it only once.
      if (!playedHalvesRef.current.claim(key)) continue;
      playHalfEndSound(key);
    }
  }, [fieldId, halfEndEvents, snapshot.state]);

  // Clear the remembered half when the clock is reset, when a new time is set
  // (the clock run changes), or when the match goes back to the start. Then the
  // next 00:00 rings again.
  useEffect(() => {
    const prev = seenTimerRef.current;

    seenTimerRef.current = matchId
      ? { matchId, period: timerPeriod, anchorAt: timerAnchorAt, running: timerRunning }
      : null;

    if (!matchId || !prev) return;

    const restarted =
      !prev.running && timerRunning && timerPeriod === 1 && timerElapsedMs === 0 && timerPeriodStart === 0;

    const newRun =
      prev.matchId === matchId &&
      timerRunning &&
      (prev.anchorAt !== timerAnchorAt || prev.period !== timerPeriod);

    if (!restarted && !newRun) return;

    playedHalvesRef.current.clear(matchId, restarted ? 1 : timerPeriod);
  }, [matchId, timerPeriod, timerAnchorAt, timerRunning, timerElapsedMs, timerPeriodStart]);

  // Ring the horn from the local clock anchor when the half runs out, so it
  // sounds at 00:00 instead of waiting for the server's half-second sweep and
  // the WebSocket message. The server event still arrives afterwards and is
  // skipped because the key is already in `playedHalvesRef`.
  useEffect(() => {
    if (!matchId || !timerRunning || timerMode !== 'down' || timerExpired) return;

    const key = halfEndRunKey(matchId, timerPeriod, timerAnchorAt);

    if (playedHalvesRef.current.has(key)) return;

    const due = halfEndDueInMs(match, serverNow());

    if (due === null) return;

    const id = window.setTimeout(() => {
      if (!playedHalvesRef.current.claim(key)) return;
      playHalfEndSound(key);
    }, due);

    return () => window.clearTimeout(id);
    // Re-arm whenever the timer is re-anchored, paused, resumed or changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldId, matchId, timerRunning, timerAnchorAt, timerElapsedMs, timerPeriodStart, timerPeriodDuration, timerPeriod, timerMode, timerExpired]);

  useWakeLock(Boolean(match && match.state === 'RUNNING'));

  /* ---------------- claim the field so two phones cannot fight ---------------- */
  // `t` changes whenever the locale does, and the claim effect re-runs whenever
  // `claim` does -- a hall-wide language switch would release and re-claim the
  // field in front of the audience. The mirror keeps `claim` locale-stable.
  const tRef = useRef(t);
  tRef.current = t;

  const claim = useCallback(
    async (force: boolean) => {
      const result = await live.command('field.claim', { fieldId, force }, { silent: true });
      setLockError(result.ok ? null : result.error ?? tRef.current('op.controlledByOther'));

      return result.ok;
    },
    [fieldId],
  );

  useEffect(() => {
    if (!canControl) return;
    void claim(false);

    return () => {
      void live.command('field.release', { fieldId, force: false }, { silent: true });
    };
  }, [canControl, claim, fieldId]);

  const run = useCallback(
    async (action: string, payload: CommandPayload = {}) => {
      if (busy) return;
      setBusy(true);
      // A caller may name a specific match (loading the next queued match onto
      // this field). Only fall back to the match already on the field when it
      // does not -- spreading `matchId` last used to overwrite the requested
      // match, so "load this match here" silently did nothing.
      const result = await live.command(action, { matchId: match?.id, ...payload, fieldId });
      setBusy(false);

      if (!result.ok && result.code === 'FIELD_LOCKED') {
        setLockError(result.error ?? t('op.lockedByOther'));
      }

      return result;
    },
    [busy, fieldId, match?.id, t],
  );

  const score = (side: 'A' | 'B', delta: number) => void run('match.score', { side, delta });

  const start = () => void run('match.start');
  const endPause = () => void run('match.endPause');

  // The queue is the fastest way to put the next fixture on this field: one tap
  // places it, the same command the host dashboard uses.
  const assign = async (matchId: string, target: FieldId) => {
    const result = await live.command('match.assign', { matchId, fieldId: target });

    if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
  };

  const pause = () => void run(match?.state === 'PAUSED' ? 'match.resume' : 'match.pause');
  const undo = () => void run('match.undo');
  const redo = () => void run('match.redo');

  const nextAvailable = useMemo(() => (state ? nextReady(state, fieldId) : null), [state, fieldId]);

  /* --- this match's scoring log, newest first (the wide screen's rail) ------- */
  const actions = useMemo(() => (match ? [...match.history].reverse() : []), [match]);

  const startOvertime = async () => {
    if (!match) return;
    const result = await run('match.startOvertime', { matchId: match.id });

    if (result && !result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
    else setOverlay(null);
  };

  // The finish overlay only puts the next fixture on this field. Starting it
  // stays a separate tap, so the host can check the teams before the clock runs.
  const loadNext = async () => {
    if (!nextAvailable) return;
    const result = await run('match.assign', { matchId: nextAvailable.id });

    if (result && !result.ok) {
      live.pushToast('warn', result.error ?? t('err.generic'));

      return;
    }

    setOverlay(null);
  };

  /* ---------------- keyboard shortcuts ---------------- */
  useHotkeys(
    {
      ' ': () => {
        if (!match) return;

        if (match.state === 'HALFTIME') endPause();
        else if (match.state === 'RUNNING' || match.state === 'PAUSED') pause();
        else start();
      },
      '1': () => score('A', 1),
      '2': () => score('B', 1),
      u: undo,
      r: redo,
      e: () => match && setDialog({ kind: 'end', match }),
    },
    canControl,
  );

  if (!state || !field) {
    if (state && !field) {
      return (
        <div className="op">
          <div className="op__bar">
            <span className="op__field">{t('field.label', { n: fieldId })}</span>
            <ConnectionBadge />
          </div>
          <div className="empty">{t('op.noField', { n: fieldId })}</div>
        </div>
      );
    }

    return (
      <div className="op">
        <div className="op__bar">
          <span className="op__field">{t('field.label', { n: fieldId })}</span>
          <ConnectionBadge />
        </div>
        <div className="empty">{t('conn.connecting')}…</div>
      </div>
    );
  }

  return (
    <div className="op">
      {/* The field panel below carries the "Feld 1 · Match 1 · Match 1" header,
          so this bar only holds session status -- no second field title. */}
      <div className="op__bar">
        <span className="op__status">
          {snapshot.role === 'spectator' ? (
            <Badge tone="danger">
              <IconLock size={11} /> {t('role.spectator')}
            </Badge>
          ) : null}
          <ConnectionBadge compact />
        </span>
      </div>

      {lockError ? (
        <div className="op-lock" role="alert">
          <strong>{t('op.lockTitle', { field: fieldDisplayName(field.name, fieldId, asTranslate(t)) })}</strong>
          <span className="small dim">{lockError}</span>
          <p className="hint">{t('op.lockHint')}</p>
          <Button tone="danger" onClick={() => void claim(true)}>
            {t('op.takeOver', { field: fieldDisplayName(field.name, fieldId, asTranslate(t)) })}
          </Button>
        </div>
      ) : null}

      {!canControl && !snapshot.pinChallenge ? (
        <div className="op-lock">
          <strong>{t('op.readOnlyTitle')}</strong>
          <span className="small dim">
            {snapshot.authNotice ?? t('err.readOnly')}
          </span>
        </div>
      ) : null}

      {snapshot.pinChallenge ? (
        <PinPrompt
          message={snapshot.authNotice ?? t('op.pinRequired')}
          onSubmit={(pin) => {
            rememberPin(pin);
            live.submitPin(pin);
          }}
        />
      ) : null}

      <div className="op__body">
        <aside className="op__rail" aria-label={t('role.operator')}>
          {state ? (
            <Panel
              title={fieldDisplayName(state.fields[fieldId]?.name, fieldId, asTranslate(t))}
              flush
            >
              <div className="stack g3" style={{ padding: 'var(--space-3)' }}>
                <div>
                  <p className="display-zone__label">{t('display.title')}</p>
                  <DisplayScreenPicker
                    fieldIds={[fieldId]}
                    activeField={fieldId}
                    density="sheet"
                    showPublicWebsite={false}
                  />
                </div>
                <div>
                  <p className="display-zone__label">{t('op.recentActions')}</p>
                  {actions.length > 0 ? (
                    <ul className="op-log">
                      {actions.map((action) => (
                        <li key={action.id} className="op-log__row">
                          <span className="op-log__time">{formatTime(action.ts)}</span>
                          <span className="op-log__what">
                            {action.participantId ? nameOf(state, action.participantId) : t('action.correct')}
                            {action.delta !== 0 ? ` ${action.delta > 0 ? '+' : ''}${action.delta}` : ''}
                          </span>
                          <span className="op-log__score tnum">
                            {action.prevA}:{action.prevB} → {action.nextA}:{action.nextB}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="op-panel__body dim">{t('fc.noActions')}</p>
                  )}
                </div>
              </div>
            </Panel>
          ) : null}
        </aside>

        <div className="op__main">
          {/* The exact field panel from the host dashboard: same header, score
              block, buttons and clock. */}
          <FieldCard
            state={state}
            fieldId={fieldId}
            controlLink={snapshot.links.find((link) => link.purpose === `field-${fieldId}`) ?? null}
            displayLink={snapshot.links.find((link) => link.purpose === `display-${fieldId}`) ?? null}
            onAssign={() => setDialog({ kind: 'assign' })}
            onEndMatch={(m, panel) => setDialog({ kind: 'end', match: m, panel })}
            onCorrect={(m) => setDialog({ kind: 'correct', match: m })}
            onOverride={(m) => setDialog({ kind: 'override', match: m })}
            onUnassign={(id, title) => setDialog({ kind: 'unassign', fieldId: id, title })}
          />
          {/* The field's queue lives directly under its control panel, so the
              next fixture is always one scroll away from the score buttons. */}
          <QueuePanel
            state={state}
            fieldId={fieldId}
            isAdmin={canControl}
            onAssign={(matchId, target) => void assign(matchId, target)}
          />
          {/* The table of the group that plays on this field, under the queue. */}
          <FieldGroupTable state={state} fieldId={fieldId} />
        </div>
      </div>

      {dialog?.kind === 'end' ? (
        <EndMatchDialog
          match={dialog.match}
          initialPanel={dialog.panel}
          onClose={() => setDialog(null)}
          onFinished={(winnerId) => {
            // Ending the match is the final whistle, not a half end: no horn.
            setOverlay({
              matchId: dialog.match.id,
              winner:
                winnerId === dialog.match.participantAId
                  ? 'A'
                  : winnerId === dialog.match.participantBId
                    ? 'B'
                    : null,
            });
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'assign' && state ? (
        <AssignMatchDialog state={state} fieldId={fieldId} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'correct' ? (
        <ScoreCorrectionDialog match={dialog.match} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'override' ? (
        <ManualOverrideDialog match={dialog.match} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'unassign' ? (
        <UnassignDialog fieldId={dialog.fieldId} matchTitle={dialog.title} onClose={() => setDialog(null)} />
      ) : null}

      {overlay && !dialog ? (
        <WinnerOverlay
          state={state}
          match={state.matches[overlay.matchId] ?? match}
          next={nextAvailable}
          canControl={canControl}
          onLoadNext={loadNext}
          onStartOvertime={startOvertime}
          onClose={() => setOverlay(null)}
        />
      ) : null}
    </div>
  );
}

function WinnerOverlay({
  state,
  match,
  next,
  canControl,
  onLoadNext,
  onStartOvertime,
  onClose,
}: {
  state: NonNullable<ReturnType<typeof useLive>['state']>;
  match: Match | null;
  next: Match | null;
  canControl: boolean;
  onLoadNext: () => void;
  onStartOvertime: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();

  if (!match) return null;
  const winner = match.winnerId ? nameOf(state, match.winnerId) : null;

  return (
    <div className="op-win" role="dialog" aria-modal="true">
      <div className="op-win__panel">
        <span className="tiny dim">{t('match.finished')}</span>
        <span className="op-win__title">{match.roundName}</span>
        <span className="op-win__score">
          {match.scoreA} : {match.scoreB}
        </span>
        <span style={{ fontSize: 'var(--step-2)' }}>
          {winner ? (
            <>
              {t('score.winner')}: <strong>{winner}</strong>
            </>
          ) : (
            <span className="dim">{t('score.draw')}</span>
          )}
        </span>
        <span className="hint">{t('op.bracketUpdated')}</span>

        {next ? (
          <div className="stack g2">
            <span className="tiny faint">{t('op.nextAvailable')}</span>
            <span style={{ fontWeight: 650 }}>
              {nameOf(state, next.participantAId)} vs {nameOf(state, next.participantBId)}
            </span>
          </div>
        ) : (
          <span className="hint">{t('op.nothingElseReady')}</span>
        )}

        <div className="op-win__actions">
          <button type="button" className="op-btn op-btn--ghost" onClick={onClose}>
            {t('action.close')}
          </button>
          {!winner && !match.overtime && canControl ? (
            <button type="button" className="op-btn op-btn--ghost" onClick={onStartOvertime}>
              {t('match.playOvertime')}
            </button>
          ) : null}
          <button
            type="button"
            className="op-btn op-btn--start"
            onClick={onLoadNext}
            disabled={!next || !canControl}
          >
            {t('op.loadNext')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Blocking PIN prompt for control links. The host never grants a field scope
 * until the PIN matched, so refusing here really does leave the session
 * read-only rather than pretending.
 */
function PinPrompt({ message, onSubmit }: { message: string; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const { t } = useI18n();
  const valid = /^[0-9]{4,8}$/.test(pin);

  return (
    <div className="op-win" role="dialog" aria-modal="true">
      <form
        className="op-win__panel"
        onSubmit={(event) => {
          event.preventDefault();

          if (valid) onSubmit(pin);
        }}
      >
        <span className="tiny dim">{t('settings.requirePin')}</span>
        <span className="op-win__title">{t('op.unlockTitle')}</span>
        <p className="small dim">{message}</p>
        <input
          className="input input--num"
          style={{ fontSize: 'var(--step-3)', height: 'var(--touch-lg)', textAlign: 'center' }}
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
          aria-label={t('dialog.pin')}
          placeholder="••••"
        />
        <button type="submit" className="op-btn op-btn--start" disabled={!valid}>
          {t('op.unlock')}
        </button>
        <p className="hint">{t('op.pinHint')}</p>
      </form>
    </div>
  );
}

/**
 * Next match this operator may load: this field's own matches first, then a
 * match either field may host. A match owned by the other field is never pulled
 * onto this one.
 */
function nextReady(
  state: NonNullable<ReturnType<typeof useLive>['state']>,
  fieldId: FieldId,
): Match | null {
  const rank = new Map(state.matchOrder.map((id, index) => [id, index]));

  const ready = Object.values(state.matches).filter(
    (match) => match.state === 'READY' && !match.fieldId && match.participantAId && match.participantBId,
  );

  ready.sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999) || a.round - b.round || a.position - b.position);
  const own = ready.find((match) => homeFieldOf(state, match) === fieldId);

  if (own) return own;

  return ready.find((match) => homeFieldOf(state, match) === null) ?? null;
}
