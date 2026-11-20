/**
 * The queue of level custom groups that still need a 4-metre shootout.
 *
 * The engine withholds a tied group's ranking, so the games reading it stay out
 * of the match queue until every pair in this dialog has an answer. Closing the
 * window never hides the warning: it only gives the desk back.
 */
import { useRef, useState } from 'react';
import type { CustomTie } from '../../shared/customTies';
import { nameOf } from '../../shared/matchUtils';
import { useLive } from '../lib/hooks';
import { live } from '../lib/live';
import { useI18n } from '../lib/useI18n';
import { Button, Modal } from './primitives';

export function CustomTieBreakDialog({ ties, onClose }: { ties: CustomTie[]; onClose: () => void }) {
  const { state } = useLive();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  // The queue shrinks as answers land; its original length is the denominator
  // of the progress line, not whatever is left half way through.
  const total = useRef(ties.length).current;
  const done = total - ties.length;

  const decide = async (tie: CustomTie, winnerId: string, loserId: string) => {
    setBusy(true);

    const result = await live.command('custom.tieBreak', {
      groupId: tie.groupId,
      winnerId,
      loserId,
    });

    setBusy(false);

    if (!result.ok) live.pushToast('error', result.error ?? t('err.generic'));
  };

  return (
    <Modal
      title={t('custom.tieTitle')}
      onClose={onClose}
      footer={
        <Button tone="ghost" onClick={onClose}>
          {t('action.close')}
        </Button>
      }
    >
      <div className="stack g3">
        <p className="banner banner--warn" style={{ border: 0, borderRadius: 'var(--radius)' }}>
          {t('custom.tieBanner')}
        </p>

        {ties.length === 0 ? (
          <p>{t('custom.tieAllSolved')}</p>
        ) : (
          <>
            <p className="small dim">{t('custom.tieProgress', { done, total })}</p>
            {ties.map((tie) => {
              const a = state ? nameOf(state, tie.aId) : tie.aId;
              const b = state ? nameOf(state, tie.bId) : tie.bId;

              return (
                <div className="stack g2" key={`${tie.groupId}:${tie.aId}:${tie.bId}`}>
                  <strong className="small">{tie.groupName}</strong>
                  <p className="small">{t('custom.tiePrompt', { a, b })}</p>
                  <div className="stack g1">
                    <Button disabled={busy} onClick={() => void decide(tie, tie.aId, tie.bId)}>
                      {t('custom.tieWinner', { team: a })}
                    </Button>
                    <Button disabled={busy} onClick={() => void decide(tie, tie.bId, tie.aId)}>
                      {t('custom.tieWinner', { team: b })}
                    </Button>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </Modal>
  );
}
