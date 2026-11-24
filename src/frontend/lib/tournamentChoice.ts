/**
 * Which of the tournaments currently running on the host a read-only page is
 * looking at. Several events can be parked on different fields at once, but a
 * report page can only show one at a time, so it follows this choice.
 */
import { useMemo } from 'react';
import type { FieldId, FieldRun, TournamentState } from '../../shared/types';
import { stateForField } from '../../shared/matchUtils';
import { useLive, useLocalStorage } from './hooks';

export interface TournamentOption {
  /** Tournament id, shared by every field that plays the same event. */
  id: string;
  name: string;
  /** A field whose run carries this tournament, for `stateForField`. */
  fieldId: FieldId;
  /** Where it is played, for the option label. */
  fields: string;
}

const STORAGE_KEY = 'tsb.view.tournament';

export interface TournamentChoice {
  /** The live snapshot, for role, links and connection status. */
  snapshot: ReturnType<typeof useLive>;
  /** The state of the tournament the page should display. */
  state: TournamentState | null;
  options: TournamentOption[];
  choice: string;
  setChoice: (id: string) => void;
}

export function useTournamentChoice(): TournamentChoice {
  const snapshot = useLive();
  const [choice, setChoice] = useLocalStorage<string>(STORAGE_KEY, '');
  const live = snapshot.state;

  const options = useMemo(() => {
    const out: TournamentOption[] = [];

    if (!live) return out;
    const current = live.tournament;

    if (current) {
      const fieldIds = current.fieldIds?.length ? current.fieldIds : Object.keys(live.fields);

      // SAFETY: fieldIds are FieldIds (or the keys of `fields`, which are the
      // same ids); activeFieldId is a FieldId and '1' is always configured.
      const fieldId = (fieldIds[0] ?? live.activeFieldId ?? '1') as FieldId;

      out.push({
        id: current.id,
        name: current.name,
        fieldId,
        fields: fieldIds.join(', '),
      });
    }

    // One option per parked event, not per field: an event on Field 1 and 2 is
    // a single tournament and must not appear twice in the picker.
    const seen = new Set<string>(out.map((option) => option.id));

    const runs: (FieldRun | null)[] = Object.values(live.fieldRuns ?? {});

    for (const run of runs) {
      if (!run || seen.has(run.runId)) continue;
      seen.add(run.runId);

      const owned = run.tournament.fieldIds?.length
        ? run.tournament.fieldIds
        : Object.keys(run.fieldMatchIds ?? {});

      out.push({
        id: run.runId,
        name: run.name,
        fieldId: run.fieldId,
        fields: owned.join(', '),
      });
    }

    return out;
  }, [live]);

  const selectedId = options.some((option) => option.id === choice) ? choice : (options[0]?.id ?? '');
  const selected = options.find((option) => option.id === selectedId) ?? null;
  const state = live && selected ? stateForField(live, selected.fieldId) : live;

  return { snapshot, state, options, choice: selectedId, setChoice };
}
