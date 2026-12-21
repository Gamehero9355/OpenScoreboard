/**
 * One playing field, shown on the host dashboard.
 *
 * This is the densest control surface in the app: score buttons, timer
 * transport, undo/redo and the field's own event history. Everything that
 * happens during a live match is reachable in one click from here, because the
 * host is usually also the person answering questions at the desk.
 */
import { useState } from 'react';
import type { FieldId, JoinLink, Match, TournamentState } from '../../shared/types';
import {
  fieldDisplayName,
  fieldInTournament,
  homeFieldOf,
  nameOf,
  openMatches,
  secondHalfWaiting,
  tournamentNameForField,
  waitingReason,
} from '../../shared/matchUtils';
import { asTranslate, useI18n } from '../lib/useI18n';
import { useNow } from '../lib/hooks';
import { canPlayOvertime } from '../../shared/customTies';
import { live } from '../lib/live';
import { formatTime, keyOf } from '../lib/util';
import { Badge, Button, ConfirmDialog, CopyableUrl } from './primitives';
import { QrCode } from './QrPanel';
import { FieldTitleBar, ScoreBlock, sidesOf } from './scoreboard';
import { IconLock, IconPause, IconPlay, IconQr, IconRedo, IconSwap, IconUndo } from './icons';

export interface FieldCardProps {
  state: TournamentState;
  fieldId: FieldId;
  onAssign: (fieldId: FieldId) => void;
  onEndMatch: (match: Match, panel?: 'overtime' | 'shootout') => void;
  onCorrect: (match: Match) => void;
  onOverride: (match: Match) => void;
  onUnassign: (fieldId: FieldId, matchTitle: string) => void;
  /** This field's operator control link (admin sessions only, null otherwise). */
  controlLink?: JoinLink | null;
  /** This field's public display-board link (visible to every role). */
  displayLink?: JoinLink | null;
}

export function FieldCard(props: FieldCardProps) {
  const { state, fieldId } = props;
  const { t } = useI18n();
  const field = state.fields[fieldId];
  const match = field.matchId ? state.matches[field.matchId] ?? null : null;

  return (
    <section className="field" aria-label={fieldDisplayName(field.name, fieldId, asTranslate(t))}>
      <FieldTitleBar
        state={state}
        fieldId={fieldId}
        match={match}
        right={
          <>
            {(() => {
              const tournament = tournamentNameForField(state, fieldId);

              if (tournament) {
                return (
                  <Badge tone="info" className="badge--shrink" title={tournament}>
                    {tournament}
                  </Badge>
                );
              }

              return fieldInTournament(state, fieldId) ? null : <Badge tone="neutral">{t('host.fieldNotUsed')}</Badge>;
            })()}
            {field.controlledBy ? (
              <Badge tone="accent" title={t('fc.controlSince', { time: formatTime(field.controlledSince ?? Date.now()) })}>
                <IconLock size={11} />
                {field.controlledBy}
              </Badge>
            ) : null}
            <Button
              size="sm"
              tone="ghost"
              onClick={() => window.open(`/field/${fieldId}`, '_blank', 'noopener,width=520,height=900')}
              title={t('fc.openOperator')}
            >
              {t('role.operator')}
            </Button>
          </>
        }
      />
      <div className="field__body">
        {match ? <LiveMatch {...props} match={match} /> : <IdleField {...props} />}
        <FieldQrCodes
          operatorLink={props.controlLink ?? null}
          displayLink={props.displayLink ?? null}
          hasTournament={Boolean(state.tournament)}
          fieldName={fieldDisplayName(field.name, fieldId, asTranslate(t))}
        />
      </div>
    </section>
  );
}

/**
 * QR codes belonging to this field, shown on the field itself: the public
 * display board plus (for admins, once a tournament exists) the operator
 * code. The operator code is generated with the tournament, so before one
 * exists there is nothing to scan yet.
 */
function FieldQrCodes({
  operatorLink,
  displayLink,
  hasTournament,
  fieldName,
}: {
  operatorLink: JoinLink | null;
  displayLink: JoinLink | null;
  hasTournament: boolean;
  fieldName: string;
}) {
  // QR links are important during setup, but the field queue is the routine
  // action during play. Keep the links available without letting them push the
  // queue below the first screen by default.
  const [open, setOpen] = useState(false);
  const { t } = useI18n();

  if (!operatorLink && !displayLink) return null;

  return (
    <div className="stack g2" style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--space-3)' }}>
      <div className="between">
        <span className="tiny dim row g2">
          <IconQr size={12} /> {t('fc.qrCodes')}
        </span>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? t('action.hide') : t('action.show')}
        </button>
      </div>
      {open ? (
        <div className="grid-2">
          {displayLink ? (
            <FieldQrTile
              link={displayLink}
              title={t('nav.display')}
              hint={t('fc.displayHint', { field: fieldName })}
            />
          ) : null}
          {operatorLink ? (
            hasTournament ? (
              <FieldQrTile
                link={operatorLink}
                title={t('role.operator')}
                hint={t('fc.operatorHint', { field: fieldName })}
              />
            ) : (
              <div className="stack g2">
                <span className="tiny dim">{t('role.operator')}</span>
                <p className="hint">{t('fc.operatorPending', { field: fieldName })}</p>
              </div>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FieldQrTile({ link, title, hint }: { link: JoinLink; title: string; hint: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  return (
    <div className="stack g2">
      <span className="tiny dim">{title}</span>
      <QrCode text={link.url} compact alt={t('fc.qrAlt', { title })} />
      <p className="hint">{hint}</p>
      <CopyableUrl
        url={link.url}
        label={copied ? t('fc.copied') : t('fc.copyLink')}
        onCopied={(ok) => {
          setCopied(ok);
          window.setTimeout(() => setCopied(false), 1500);
        }}
      />
    </div>
  );
}

function IdleField({ state, fieldId, onAssign }: FieldCardProps) {
  const suggestion = suggestNext(state, fieldId);
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();

  // One click loads the top of this field's own queue — no picking dialog.
  const assignTop = async () => {
    if (!suggestion) {
      onAssign(fieldId);

      return;
    }

    setBusy(true);
    const result = await live.command('match.assign', { matchId: suggestion.id, fieldId });
    setBusy(false);

    if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
  };

  return (
    <>
      <div className="field__empty stack g3" style={{ alignItems: 'center' }}>
        <span>
          {state.fields[fieldId].name} {t('field.free')}
        </span>
        {suggestion ? (
          <span className="dim small">
            {t('fc.nextInQueue')} {nameOf(state, suggestion.participantAId)} vs{' '}
            {nameOf(state, suggestion.participantBId)}
          </span>
        ) : null}
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <Button tone="primary" onClick={assignTop} busy={busy}>
            {suggestion ? t('action.autoAssign') : t('action.assign')}
          </Button>
          {suggestion ? (
            <Button tone="ghost" onClick={() => onAssign(fieldId)} title={t('fc.pickDifferent')}>
              {t('fc.choose')}
            </Button>
          ) : null}
        </div>
      </div>
      {suggestion ? null : (
        <p className="hint">{t('fc.nothingReady')}</p>
      )}
    </>
  );
}

function LiveMatch({
  state,
  fieldId,
  match,
  onEndMatch,
  onCorrect,
  onOverride,
  onUnassign,
}: FieldCardProps & { match: Match }) {
  const [showHistory, setShowHistory] = useState(false);
  // Recording a shootout changed the match record at once, so a stray tap on
  // the field card was enough to set it. Ask first, like the Verlängerung.
  const [shootoutConfirm, setShootoutConfirm] = useState(false);
  const [shootoutBusy, setShootoutBusy] = useState(false);
  const now = useNow(1000);
  const { t } = useI18n();
  const increments = state.settings.scoringIncrements;
  const running = match.state === 'RUNNING';
  const paused = match.state === 'PAUSED';
  const halftime = match.state === 'HALFTIME';
  // The halftime pause was ended but the second half clock has not started.
  const waitingSecondHalf = secondHalfWaiting(match);
  const finished = match.state === 'FINISHED';
  const playable = Boolean(match.participantAId && match.participantBId);

  /**
   * Whether the break can still be called: a match played in two halves, still
   * in the first of them, and under way. The button appears exactly while it
   * does something, so the row never carries a control that cannot work.
   */
  const firstHalfLive =
    match.timer.periodCount === 2 && match.timer.period === 1 && (running || paused);

  const score = (side: 'A' | 'B', delta: number) =>
    live.command('match.score', { matchId: match.id, side, delta, fieldId });

  const recordShootout = async (): Promise<void> => {
    setShootoutBusy(true);
    const result = await live.command('match.recordShootout', { matchId: match.id, fieldId });
    setShootoutBusy(false);
    setShootoutConfirm(false);

    if (!result.ok) live.pushToast('error', result.error ?? t('err.generic'));
  };

  // Use the same swapped order the score block shows, but keep each entry's
  // canonical side for the command so a tap scores for the team named above it.
  const sides = sidesOf(state, match);

  const deltas = [...new Set([...increments, -1])];

  return (
    <>
      <ScoreBlock
        state={state}
        match={match}
        onEditDuration={(durationSec) =>
          void live.command('match.setTimer', { durationSec, matchId: match.id, fieldId })
        }
        onEditBreak={(remainingSec) => {
          void live.command('break.setTime', { remainingSec, matchId: match.id, fieldId }).then((result) => {
            if (!result.ok) live.pushToast('error', result.error ?? t('settings.rejected'));
          });
        }}
      />

      <div className="score__controls" role="group" aria-label={t('a11y.score')}>
        {sides.map((entry) => (
          <div key={entry.side} className="stack g1 grow">
            <span className="tiny faint nowrap">{entry.name}</span>
            <div className="btn-row">
              {deltas.map((delta) => (
                <Button
                  key={keyOf(entry.side, delta)}
                  size="sm"
                  disabled={finished || !playable}
                  onClick={() => score(entry.side, delta)}
                  title={
                    delta > 0
                      ? t('fc.addPoints', { n: Math.abs(delta), name: entry.name })
                      : t('fc.subtractPoints', { n: Math.abs(delta), name: entry.name })
                  }
                >
                  {delta > 0 ? `+${delta}` : delta}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="row g2 wrap field__transport">
        {/* The clock button always comes first; the half that follows it sits
            immediately to its right so the host never has to hunt for it. */}
        {halftime ? (
          /* The clock on the card is the break countdown at halftime. The
             operator can still hold it while the teams are not back yet. */
          <Button
            className={match.timer.breakRemainingMs !== null ? 'btn--paused' : undefined}
            title={t(match.timer.breakRemainingMs !== null ? 'fc.resumeBreak' : 'fc.holdBreak')}
            onClick={() =>
              live.command('break.toggle', { matchId: match.id, fieldId })
            }
          >
            {t('action.resume')}
          </Button>
        ) : !running && !paused ? (
          <Button
            tone="primary"
            disabled={!playable || finished}
            onClick={() => live.command('match.start', { matchId: match.id, fieldId })}
          >
            {t('action.start')}
          </Button>
        ) : waitingSecondHalf ? (
          <Button
            tone="primary"
            disabled={finished}
            onClick={() => live.command('match.resume', { matchId: match.id, fieldId })}
          >
            <IconPlay size={14} />
            {t('op.startSecondHalf')}
          </Button>
        ) : (
          <Button
            className={!match.timer.running ? 'btn--paused' : undefined}
            disabled={finished || match.timer.expired}
            onClick={() =>
              live.command(paused ? 'match.resume' : 'match.pause', { matchId: match.id, fieldId })
            }
          >
            {paused ? <IconPlay size={14} /> : <IconPause size={14} />}
            {t('action.resume')}
          </Button>
        )}
        {halftime ? (
          <Button
            tone="primary"
            disabled={!playable || finished}
            onClick={() => live.command('match.endPause', { matchId: match.id, fieldId })}
          >
            {t('action.endPause')}
          </Button>
        ) : null}
        {/* During the first half the same slot ends it: the clock stops and the
            teams change over, but the match goes on. Only the first half can end
            this way -- the second half is the last period, and ending it is
            ending the match, which the button further right does with the
            winner still to be decided. */}
        {firstHalfLive ? (
          <Button
            disabled={!playable}
            onClick={() => live.command('match.endHalf', { matchId: match.id, fieldId })}
            title={t('fc.endHalfHint')}
          >
            {t('action.endHalf')}
          </Button>
        ) : null}
        <Button
          disabled={match.history.length === 0}
          onClick={() => live.command('match.undo', { matchId: match.id, fieldId })}
          title={t('settings.scUndo')}
        >
          <IconUndo size={14} /> {t('action.undo')}
        </Button>
        <Button
          disabled={match.redoStack.length === 0}
          onClick={() => live.command('match.redo', { matchId: match.id, fieldId })}
          title={t('settings.scRedo')}
        >
          <IconRedo size={14} /> {t('action.redo')}
        </Button>
        <Button disabled={finished} onClick={() => live.command('match.reset', { matchId: match.id, fieldId })}>
          {t('action.reset')}
        </Button>
        <Button
          disabled={!canPlayOvertime(match, now)}
          onClick={() => onEndMatch(match, 'overtime')}
          title={
            match.timer.expired || (match.scoreA === match.scoreB && !match.overtime)
              ? t('custom.overtimeShort')
              : t('custom.overtimeFullTimeHint')
          }
        >
          {t('custom.overtimeShort')}
        </Button>
        <Button
          disabled={finished || !playable}
          onClick={() => setShootoutConfirm(true)}
          title={t('custom.shootoutShort')}
        >
          {t('custom.shootoutShort')}
        </Button>
        <Button tone="danger" disabled={finished || !playable} onClick={() => onEndMatch(match)}>
          {t('action.chooseWinnerFinish')}
        </Button>
      </div>

      <div className="row g2 wrap">
        <Button size="sm" tone="ghost" onClick={() => onCorrect(match)}>
          {t('action.correct')}
        </Button>
        <Button size="sm" tone="ghost" onClick={() => onOverride(match)}>
          {t('action.override')}
        </Button>
        <Button
          size="sm"
          tone="ghost"
          onClick={() => onUnassign(fieldId, `${nameOf(state, match.participantAId)} vs ${nameOf(state, match.participantBId)}`)}
        >
          <IconSwap size={12} /> {t('action.unassign')}
        </Button>
        <Button
          size="sm"
          tone="ghost"
          onClick={() =>
            live.command('match.finish', { matchId: match.id, winner: null, force: false }).then((result) => {
              if (!result.ok) live.pushToast('warn', result.error ?? t('err.generic'));
            })
          }
          disabled={finished || !playable}
          title={t('fc.finishFromScore')}
        >
          {t('action.finishFromScore')}
        </Button>
      </div>

      {waitingReason(state, match, asTranslate(t)) ? <p className="hint">{waitingReason(state, match, asTranslate(t))}</p> : null}
      {finished ? (
        <p className="small">
          {t('score.winner')}: <strong>{nameOf(state, match.winnerId, t('score.draw'))}</strong>
          {match.finishedAt ? (
            <span className="faint">
              {' '}
              · {t('match.finished')} {formatTime(match.finishedAt)}
            </span>
          ) : null}
        </p>
      ) : null}

      <div className="between">
        <span className="tiny faint">
          {match.roundName} · {t('dialog.matchLabel', { n: match.position + 1 })}
          {match.isThirdPlace ? ` · ${t('round.thirdPlace')}` : ''}
        </span>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => setShowHistory((value) => !value)}
        >
          {showHistory ? t('fc.hideLog', { n: match.history.length }) : t('fc.showLog', { n: match.history.length })}
        </button>
      </div>

      {shootoutConfirm ? (
        <ConfirmDialog
          title={t('custom.shootoutTitle')}
          confirmLabel={t('custom.shootoutConfirmAction')}
          busy={shootoutBusy}
          onCancel={() => setShootoutConfirm(false)}
          onConfirm={() => void recordShootout()}
          body={
            <div className="stack g2">
              <p>
                {nameOf(state, match.participantAId)} <span className="faint">vs</span>{' '}
                {nameOf(state, match.participantBId)}
              </p>
              <p>{t('custom.shootoutConfirmBody', { a: match.scoreA, b: match.scoreB })}</p>
            </div>
          }
        />
      ) : null}

      {showHistory ? (
        <div className="compact-list" style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}>
          {match.history.length === 0 ? (
            <p className="empty">{t('fc.noActions')}</p>
          ) : (
            [...match.history].reverse().map((action) => (
              <div className="compact-list__row" key={action.id}>
                <span className="tiny faint mono">{formatTime(action.ts)}</span>
                <span className="grow nowrap">
                  {action.participantId ? nameOf(state, action.participantId) : t('action.correct')}{' '}
                  {action.delta !== 0 ? (
                    <span className={action.delta > 0 ? '' : 'dim'}>
                      {action.delta > 0 ? `+${action.delta}` : action.delta}
                    </span>
                  ) : null}
                  {action.note ? <span className="faint"> · {action.note}</span> : null}
                </span>
                <span className="tiny faint nowrap">
                  {action.prevA}:{action.prevB} → {action.nextA}:{action.nextB}
                </span>
                <span className="tiny faint nowrap">{action.actor}</span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </>
  );
}

/**
 * The match this field should pick up next: its own first (both players were
 * registered here), then a match either field may host. Another field's match
 * is never suggested, so the desk is never nudged into taking over the other
 * field's queue.
 */
function suggestNext(state: TournamentState, fieldId: FieldId): Match | null {
  // `openMatches` is the ordering every queue panel shows (bracket rank, then
  // round, then position) -- suggesting by rank alone would disagree with the
  // list right above it whenever round or position decides the tie.
  const ready = openMatches(state).filter(
    (match) => match.state === 'READY' && !match.fieldId && match.participantAId && match.participantBId,
  );

  const own = ready.find((match) => homeFieldOf(state, match) === fieldId);

  if (own) return own;

  return ready.find((match) => homeFieldOf(state, match) === null) ?? null;
}
