/**
 * The custom tournament's standings: one table per authored group, plus the
 * final ranking the placement games have decided so far.
 *
 * Every number is server state (`state.custom.tables`, `state.custom.places`)
 * recomputed after each result -- nothing here derives points or ranks, for
 * the same reason the Radball tables do not: a screen that recomputes is a
 * second referee.
 */
import type { TournamentState } from '../../shared/types';
import { pendingCustomTies } from '../../shared/customTies';
import { ordinal } from '../../shared/matchUtils';
import { fieldDisplayName, logoOf, nameOf } from '../../shared/matchUtils';
import { asTranslate, useI18n } from '../lib/useI18n';
import { Empty, Panel } from './primitives';
import { CrestWithName } from './TeamCrest';
import { StandingsTable } from './RadballStandings';

export function CustomStandings({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const custom = state.custom;
  const openTies = pendingCustomTies(state);

  if (!custom || custom.groupOrder.length === 0) return null;

  return (
    <>
      {custom.groupOrder.map((groupId) => {
        const group = custom.groups[groupId];

        if (!group) return null;
        const ranked = custom.rankings[groupId];
        const needsShootout = openTies.some((tie) => tie.groupId === groupId);

        return (
          <Panel key={groupId} title={group.name} flush>
            <div className="rb-phase">
              <section className="rb-group">
                <header className="between">
                  <h3 className="rb-group__title">{group.name}</h3>
                  <span className="tiny faint">
                    {group.fieldId
                      ? `${fieldDisplayName(state.fields[group.fieldId]?.name, group.fieldId, asTranslate(t))} · `
                      : null}
                    {ranked ? t('custom.rankingPublished') : needsShootout ? t('custom.tieTitle') : t('custom.rankingPending')}
                  </span>
                </header>
                <StandingsTable state={state} rows={custom.tables[groupId] ?? []} cut={0} />
              </section>
            </div>
          </Panel>
        );
      })}
      <CustomFinalPlaces state={state} />
    </>
  );
}

/**
 * The final places alone, so Results can show them without the group tables:
 * with one group the tables are the generic participant statistics, but the
 * places the placement games decided belong on Results either way.
 */
export function CustomFinalPlaces({ state }: { state: TournamentState }) {
  const { t } = useI18n();
  const custom = state.custom;

  if (!custom || custom.groupOrder.length === 0) return null;

  return (
    <Panel title={t('custom.finalPlaces')} flush>
      {custom.places.length === 0 ? (
        <Empty>{t('custom.notDecided')}</Empty>
      ) : (
        <div className="stack g1">
          {custom.places.map((entry) => (
            <div key={entry.place} className="row g3 between">
              <span className="row g2">
                <span className="badge tnum">{ordinal(entry.place)}</span>
                {entry.teamId ? (
                  <CrestWithName logo={logoOf(state, entry.teamId)} name={nameOf(state, entry.teamId)} size="sm" />
                ) : (
                  <span className="faint">{t('radball10.tbd')}</span>
                )}
              </span>
              {entry.source ? <span className="tiny faint">{entry.source}</span> : null}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
