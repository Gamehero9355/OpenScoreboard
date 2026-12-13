/**
 * Group-game sequencing helpers (pure, no React).
 *
 * A custom tournament's group games are one flat list: the wizard's
 * `customGroupGames` becomes `state.matchOrder`, and a field works through the
 * matches it may play in exactly that order. Two groups on the same field
 * therefore play block by block -- all of Group 1, then all of Group 2 --
 * unless the host authors the sequence across group borders. The switch in the
 * group-games step exposes exactly that: one ordered list, moved as a whole.
 */

/** The part of a group the decision needs: the field it was pinned to, if any. */
export type GroupField = { fieldId: string | null };

/**
 * The fields that carry fixtures from more than one group: the ones where
 * "Group 1 first, then Group 2" is the visible order, and the ones where an
 * authored sequence changes something. A group without a field plays on every
 * field, so it counts on each of them.
 */
export function fieldsWithTwoGroups(groups: GroupField[], fieldIds: string[]): string[] {
  return fieldIds.filter(
    (fieldId) =>
      groups.filter((group) => group.fieldId === fieldId || group.fieldId === null).length > 1,
  );
}

/**
 * Move one entry `by` positions through the whole list, across group borders.
 * Returns the same array when the move would leave the list, so the caller can
 * pass the result straight to `onChange`.
 */
export function moveInSequence<T>(items: T[], index: number, by: 1 | -1): T[] {
  const target = index + by;

  if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
    return items;
  }

  const next = [...items];
  const row = items[index];
  const other = items[target];

  if (row === undefined || other === undefined) return items;
  next[index] = other;
  next[target] = row;

  return next;
}

/**
 * Move one entry to a new place in the whole list, across group borders: the
 * entry drag-and-drop settles on drop. `target` is the place in the list
 * after the move, so 0 is the top and the last index the bottom. Returns the
 * same array when the entry is already there or either index leaves the
 * list, so the caller can pass the result straight to `onChange`.
 */
export function moveToSequence<T>(items: T[], from: number, target: number): T[] {
  const last = items.length - 1;

  if (from < 0 || from > last || target < 0 || target > last || from === target) {
    return items;
  }

  const next = [...items];
  const [row] = next.splice(from, 1);

  if (row === undefined) return items;
  next.splice(target, 0, row);

  return next;
}

/**
 * The place a dragged row lands on, given the centre of the dragged row.
 *
 * Count the other rows whose midpoint sits above the centre: that count is
 * the landing place in the list with the dragged row taken out, which is
 * the same index the row holds after `moveToSequence`. Counting works in
 * both directions -- past two rows below lands two places down, and past
 * two rows above lands two places up. Keeping the last row passed in a
 * top-to-bottom scan would stop an upward drag one place up.
 */
export function sequenceDropTarget(
  boxes: readonly { top: number; height: number }[],
  from: number,
  centreY: number,
): number {
  let target = 0;

  for (let position = 0; position < boxes.length; position += 1) {
    const other = boxes[position];

    if (!other || position === from) continue;

    if (centreY > other.top + other.height / 2) target += 1;
  }

  return target;
}
