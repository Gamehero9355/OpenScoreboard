/**
 * Final places cannot be awarded from a draw.
 *
 * A custom placement game that is level after regulation needs one half of
 * Verlängerung and, if that is level too, a shootout. The engine refuses to
 * finish such a game early, so this banner is the visible reminder of what is
 * holding the ranking open -- and the shortest way back to the end-match dialog
 * where the host records the extra time.
 */
import { useMemo, useState } from 'react';
import { pendingCustomPlaceTies } from '../../shared/customTies';
import { nameOf } from '../../shared/matchUtils';
import { useLive } from '../lib/hooks';
import { useI18n } from '../lib/useI18n';
import { Button } from './primitives';
import { EndMatchDialog } from './dialogs';

export function CustomPlaceTieBanner() {
  const { state } = useLive();
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const ties = useMemo(() => (state ? pendingCustomPlaceTies(state) : []), [state]);

  // Keep the host's dialog mounted while it is open: recording the Verlängerung
  // clears the warning immediately, but the host still has to finish the match.
  if (ties.length === 0 && editingId === null) return null;
  const editing = editingId === null ? null : (state?.matches[editingId] ?? null);

  return (
    <>
      <div className="banner banner--warn">
        <div className="stack g2 grow">
          <p className="row g2">
            <strong>{t('custom.placeTieTitle')}</strong>
            <span className="grow small">{t('custom.placeTieBanner', { seconds: ties[0]?.extraTimeSec ?? 0 })}</span>
          </p>
          {ties.map((tie) => (
            <p className="row g2 small" key={tie.matchId}>
              <span className="grow">
                {tie.roundName} #{tie.position + 1} · {state ? nameOf(state, tie.aId) : tie.aId} vs{' '}
                {state ? nameOf(state, tie.bId) : tie.bId}
                {tie.stage === 'shootout' ? ` · ${t('custom.placeTieShootout')}` : ''}
              </span>
              <Button size="sm" onClick={() => setEditingId(tie.matchId)}>
                {t('custom.placeTieResolve')}
              </Button>
            </p>
          ))}
        </div>
      </div>
      {editing ? <EndMatchDialog match={editing} onClose={() => setEditingId(null)} /> : null}
    </>
  );
}
