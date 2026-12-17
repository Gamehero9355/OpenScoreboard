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
import { isValidGroupOrder } from '../../shared/standingOrder';
import { ordinal } from '../../shared/matchUtils';
import { fieldDisplayName, logoOf, nameOf } from '../../shared/matchUtils';
import { useLive } from '../lib/hooks';
import { live } from '../lib/live';
import { asTranslate, useI18n } from '../lib/useI18n';
import { Button, Empty, Panel } from './primitives';
import { CrestWithName } from './TeamCrest';
import { StandingsTable } from './RadballStandings';

export function CustomStandings({
  state,
  allowOrderEdit = false,
}: {
  state: TournamentState;
  /** Only the Results tab passes this; display boards stay read-only. */
  allowOrderEdit?: boolean;
}) {
  const { t } = useI18n();
  const snapshot = useLive();
  const custom = state.custom;
  const openTies = pendingCustomTies(state);

  if (!custom || custom.groupOrder.length === 0) return null;
  const canEdit = allowOrderEdit && snapshot.role === 'admin';

  return (
    <>
      {custom.groupOrder.map((groupId) => {
        const group = custom.groups[groupId];

        if (!group) return null;
        const ranked = custom.rankings[groupId];
        const needsShootout = openTies.some((tie) => tie.groupId === groupId);
        const rows = custom.tables[groupId] ?? [];
        const manual = isValidGroupOrder(group.teamIds, custom.manualOrders?.[groupId]);

        const sendOrder = (teamIds: string[] | null) => {
          void live.command('standings.order', { groupId, teamIds }).then((result) => {
            if (!result.ok) live.pushToast('error', result.error ?? t('err.generic'));
          });
        };

        const move = (teamId: string, direction: -1 | 1) => {
          const ids = rows.map((row) => row.teamId);
          const from = ids.indexOf(teamId);
          const to = from + direction;

          if (from < 0 || to < 0 || to >= ids.length) return;
          const neighbour = ids[to];

          if (neighbour === undefined) return;
          const next = ids.map((id) => (id === teamId ? neighbour : id === neighbour ? teamId : id));

          sendOrder(next);
        };

        return (
          <Panel key={groupId} title={group.name} flush>
            <div className="rb-phase">
              <section className="rb-group">
                <header className="between">
                  <h3 className="rb-group__title">{group.name}</h3>
                  <span className="row g2">
                    <span className="tiny faint">
                      {group.fieldId
                        ? `${fieldDisplayName(state.fields[group.fieldId]?.name, group.fieldId, asTranslate(t))} · `
                        : null}
                      {ranked ? t('custom.rankingPublished') : needsShootout ? t('custom.tieTitle') : t('custom.rankingPending')}
                    </span>
                    {canEdit && manual ? (
                      <Button size="sm" tone="ghost" onClick={() => sendOrder(null)}>
                        {t('results.autoOrder')}
                      </Button>
                    ) : null}
                  </span>
                </header>
                <StandingsTable
                  state={state}
                  rows={rows}
                  cut={0}
                  onMove={canEdit ? move : undefined}
                />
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
