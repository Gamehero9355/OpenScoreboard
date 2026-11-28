/**
 * Apply an incremental public change set to the materialized public state.
 * Pure and synchronous: it runs inside a Durable Object transaction, so no I/O
 * and no awaits are allowed.
 */
import type { PublicChanges, PublicSnapshotState, Upserts } from './protocol';

const MAX_CLIENT_EVENTS = 200;

function mergeById<T extends { id: string }>(current: T[], change: Upserts<T> | undefined): T[] {
  if (!change) return current;
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of change.upserts) byId.set(item.id, item);
  for (const id of change.removals) byId.delete(id);
  return [...byId.values()];
}

export function materialize(state: PublicSnapshotState, changes: PublicChanges): PublicSnapshotState {
  const next: PublicSnapshotState = {
    ...state,
    fields: mergeById(state.fields, changes.fields),
    participants: mergeById(state.participants, changes.participants),
    matches: mergeById(state.matches, changes.matches),
    events: changes.events ? [...state.events, ...changes.events].slice(-MAX_CLIENT_EVENTS) : state.events,
    publishedAt: Date.now(),
  };
  if (changes.tournament !== undefined) next.tournament = changes.tournament;
  // Every delta carries the full chooser list, including the selected event's
  // data. Without this the Durable Object keeps the views of the last full
  // snapshot and scores in a parked tournament never reach the public page.
  if (changes.views !== undefined) next.views = changes.views;
  if (changes.standings !== undefined) next.standings = changes.standings;
  if (changes.settings !== undefined) next.settings = changes.settings;
  return next;
}
