/**
 * The public "Standings & Schedule" screen.
 *
 * The host picks this once in the Display panel; from then on the visitor
 * decides which of the two they are looking at. The choice lives in the
 * browser's local storage, so a spectator who reloads or follows a link to
 * another field keeps the view they chose. No command is sent — the public
 * site is still read-only.
 */
import type { JSX } from 'react';
import type { FieldId, TournamentState } from '../../shared/types';
import { useLocalStorage } from '../lib/hooks';
import { useI18n } from '../lib/useI18n';
import { DisplayScreenView } from '../components/displayScreens';

type Tab = 'standings' | 'schedule';

export function PublicStandingsSchedule({
  state,
  fieldIds,
}: {
  state: TournamentState;
  fieldIds: FieldId[];
}): JSX.Element {
  const { t } = useI18n();
  const [stored, setStored] = useLocalStorage<Tab>('tsb.public.standings-tab', 'standings');
  const tab: Tab = stored === 'schedule' ? 'schedule' : 'standings';

  return (
    <div className="disp">
      <div className="disp__top">
        <span className="disp__title">{t('display.screen.rotation')}</span>
        <div className="segmented" role="group" aria-label={t('display.viewLabel')}>
          <button type="button" aria-pressed={tab === 'standings'} onClick={() => setStored('standings')}>
            {t('display.screen.standings')}
          </button>
          <button type="button" aria-pressed={tab === 'schedule'} onClick={() => setStored('schedule')}>
            {t('display.screen.results')}
          </button>
        </div>
      </div>
      <div className="dsp dsp--switch">
        <DisplayScreenView
          screen={tab === 'standings' ? 'standings' : 'results'}
          state={state}
          fieldIds={fieldIds}
        />
      </div>
    </div>
  );
}
