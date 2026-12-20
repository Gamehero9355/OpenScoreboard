/**
 * The table of the group playing on one field.
 *
 * The field operator phone shows the game, its queue and the standings of the
 * group that runs on that field, so the table is readable without walking to
 * the desk. Rows come from the server's own tables; this is read-only.
 */
import type { FieldId, TournamentState } from '../../shared/types';
import { fieldGroupsFor } from '../lib/displayStandings';
import { groupNameLabel } from '../lib/radball';
import { asTranslate, useI18n } from '../lib/useI18n';
import { Panel } from './primitives';
import { StandingsTable } from './RadballStandings';

export function FieldGroupTable({ state, fieldId }: { state: TournamentState; fieldId: FieldId }) {
  const { t } = useI18n();
  const groups = fieldGroupsFor(state, fieldId);

  if (groups.length === 0) return null;

  return (
    <>
      {groups.map((group) => {
        const title = group.kind === 'radball' ? groupNameLabel(group.name, asTranslate(t)) : group.name;

        return (
          <Panel key={group.id} title={title} flush>
            <div className="rb-phase">
              <StandingsTable state={state} rows={group.rows} cut={group.cut} />
            </div>
          </Panel>
        );
      })}
    </>
  );
}
