/**
 * The one warning a custom tournament can hold its whole next round for: a
 * group finished level on points and goal difference, so its ranking is withheld
 * until the host settles the 4-metre shootout.
 *
 * It is self-contained so the same warning can sit on the host desk, the games
 * tab and the results tab -- a half-filled "vs TBD" game is confusing wherever
 * the host happens to be looking, not just on the dashboard.
 */
import { useMemo, useState } from 'react';
import { pendingCustomTies } from '../../shared/customTies';
import { useLive } from '../lib/hooks';
import { useI18n } from '../lib/useI18n';
import { Button } from './primitives';
import { CustomTieBreakDialog } from './CustomTieBreakDialog';

export function CustomTieBanner() {
  const { state } = useLive();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ties = useMemo(() => (state ? pendingCustomTies(state) : []), [state]);

  if (ties.length === 0) return null;

  return (
    <>
      <p className="banner banner--warn">
        <strong>{t('custom.tieTitle')}</strong>
        <span className="grow small">
          {[...new Set(ties.map((tie) => tie.groupName))].join(' · ')} — {t('custom.tieBanner')}
        </span>
        <Button size="sm" onClick={() => setOpen(true)}>
          {t('custom.tieSolve')}
        </Button>
      </p>
      {open ? <CustomTieBreakDialog ties={ties} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
