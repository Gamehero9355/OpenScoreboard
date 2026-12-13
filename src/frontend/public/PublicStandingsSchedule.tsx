/**
 * The public "Standings & Schedule" screen.
 *
 * The host picks this once in the Display panel; from then on the visitor
 * decides which of the two they are looking at. A custom tournament also lets
 * them pick a group: its table and the fixtures on its field are then the only
 * ones shown. A manual schedule has no groups, so every fixture and the
 * generated standings are shown. Choices live in local storage, so a reload
 * keeps the view. No command is sent — the public site is still read-only.
 */
import { useMemo, type JSX } from 'react';
import type { FieldId, TournamentState } from '../../shared/types';
import { useLocalStorage } from '../lib/hooks';
import { asTranslate, useI18n } from '../lib/useI18n';
import { fieldDisplayName } from '../../shared/matchUtils';
import { DisplayScreenView } from '../components/displayScreens';
import { groupSchedule } from './model';
import { usePublicViews } from './PublicTournamentProvider';

type Tab = 'standings' | 'schedule';

export function PublicStandingsSchedule({
  state,
  fieldIds,
}: {
  state: TournamentState;
  fieldIds: FieldId[];
}): JSX.Element {
  const { t } = useI18n();
  const { options: tournaments, selected: tournament, setSelected: setTournament } = usePublicViews();
  const [stored, setStored] = useLocalStorage<Tab>('tsb.public.standings-tab', 'standings');
  const tab: Tab = stored === 'schedule' ? 'schedule' : 'standings';

  const groupOrder = state.tournament?.format === 'custom-tournament' ? (state.custom?.groupOrder ?? []) : [];
  const [storedGroup, setStoredGroup] = useLocalStorage<string>('tsb.public.group', '');
  const group = groupOrder.includes(storedGroup) ? storedGroup : (groupOrder[0] ?? '');
  const meta = group ? state.custom?.groups[group] : undefined;
  const fieldName = meta?.fieldId ? fieldDisplayName(state.fields[meta.fieldId]?.name, meta.fieldId, asTranslate(t)) : '';

  const viewState = useMemo(() => {
    if (!group || !state.custom || !meta) return state;
    // The group stands for its field: the schedule is the group's own fixtures
    // plus every fixture sitting on its field, including a game another group
    // owns. A fixture still in the queue has no field yet, so it is kept by
    // its group id; a field filter alone would hide everything still to come.
    const fixtures = groupSchedule(state, group, meta.fieldId);
    const matches: Record<string, (typeof state.matches)[string]> = {};

    for (const match of fixtures) matches[match.id] = match;

    return {
      ...state,
      matches,
      matchOrder: fixtures.map((match) => match.id),
      custom: {
        ...state.custom,
        groupOrder: [group],
        groups: { [group]: meta },
        tables: { [group]: state.custom.tables[group] ?? [] },
        places: [],
      },
    };
  }, [state, group, meta]);

  return (
    <div className="disp">
      <div className="disp__top">
        <span className="disp__title">{t('display.screen.rotation')}</span>
        <div className="row g2 wrap">
          {tournaments.length > 1 ? (
            <label className="row g2">
              <span className="label">{t('results.viewTournament')}</span>
              <select
                className="select"
                value={tournament}
                onChange={(event) => setTournament(event.target.value)}
                aria-label={t('results.viewTournament')}
              >
                {tournaments.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {groupOrder.length > 0 ? (
            <label className="row g2">
              <span className="label">{t('setup.groupsLabel')}</span>
              <select
                className="select"
                value={group}
                onChange={(event) => setStoredGroup(event.target.value)}
                aria-label={t('setup.groupsLabel')}
              >
                {groupOrder.map((id) => (
                  <option key={id} value={id}>
                    {state.custom?.groups[id]?.name ?? id}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="segmented" role="group" aria-label={t('display.viewLabel')}>
            <button type="button" aria-pressed={tab === 'standings'} onClick={() => setStored('standings')}>
              {t('display.screen.standings')}
            </button>
            <button type="button" aria-pressed={tab === 'schedule'} onClick={() => setStored('schedule')}>
              {t('display.screen.results')}
            </button>
          </div>
        </div>
      </div>
      {fieldName ? <p className="disp__fieldhint">{fieldName}</p> : null}
      <div className="dsp dsp--switch">
        <DisplayScreenView
          screen={tab === 'standings' ? 'standings' : 'results'}
          state={viewState}
          fieldIds={fieldIds}
        />
      </div>
    </div>
  );
}
