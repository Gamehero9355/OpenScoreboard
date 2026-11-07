/**
 * Manual-draw dealing helpers (pure, no React).
 *
 * Slots are paired into opening matches (0,1), (2,3), … Dealing one field's
 * roster always prefers whole matches: full pairs first, a leftover single
 * takes an empty pair alone (bye partner) instead of sharing a match with
 * another field. Only when the blocks mathematically cannot fit does the
 * remainder spill into the first free slots in order.
 */

/**
 * Reconcile manual bracket slots with the current roster: resize to `size`
 * and drop placements whose participant no longer exists (renamed, moved or
 * deleted mid-draw). A stale key left in a slot picker would render without
 * a matching option, showing the wrong name. Returns a new array.
 */
export function reconcileSlots(
  previous: (string | null)[],
  size: number,
  validKeys: Set<string>,
): (string | null)[] {
  const next: (string | null)[] = [];

  for (let i = 0; i < size; i += 1) {
    const kept = previous[i] ?? null;
    next.push(kept !== null && validKeys.has(kept) ? kept : null);
  }

  return next;
}

/** Fisher–Yates shuffle that returns a new array, in a new random order. */
export function shuffleKeys<T>(keys: T[]): T[] {
  const out = [...keys];

  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }

  return out;
}

/**
 * Deal `keysInOrder` into whole opening-match pairs of `slots`.
 *
 * Slots currently holding any of the dealt keys are freed first, so a field
 * can be re-dealt without touching other fields. Returns a new array.
 */
export function dealKeysIntoPairs(
  slots: (string | null)[],
  keysInOrder: string[],
): (string | null)[] {
  const next = [...slots];
  const roster = new Set(keysInOrder);

  for (let index = 0; index < next.length; index += 1) {
    const current = next[index];

    if (current !== null && roster.has(current)) next[index] = null;
  }

  const pairs: [number, number][] = [];

  for (let s = 0; s + 1 < next.length; s += 2) pairs.push([s, s + 1]);

  const queue = [...keysInOrder];

  // Whole pairs first.
  for (const [a, b] of pairs) {
    if (queue.length < 2) break;

    if (next[a] === null && next[b] === null) {
      const first = queue.shift();
      const second = queue.shift();

      if (first === undefined || second === undefined) break;
      next[a] = first;
      next[b] = second;
    }
  }

  // A leftover single prefers an empty pair (bye partner) over sharing.
  if (queue.length === 1) {
    const emptyPair = pairs.find(([a, b]) => next[a] === null && next[b] === null);

    if (emptyPair) {
      const single = queue.shift();

      if (single !== undefined) next[emptyPair[0]] = single;
    }
  }

  // Overflow (only when blocks cannot fit): first free slots in order.
  for (let index = 0; index < next.length && queue.length > 0; index += 1) {
    if (next[index] === null) {
      const key = queue.shift();

      if (key !== undefined) next[index] = key;
    }
  }

  return next;
}

/**
 * Every pairing of a round robin, in the classic ring order (each round, every
 * team plays the team opposite them; one bye sits out when the count is odd).
 *
 * The shape mirrors the engine's own `roundRobinFixtures` -- same circle
 * method -- but works on the wizard's participant keys and returns bare pairs,
 * because the games the wizard sends are a flat list the engine numbers
 * itself. An odd team count simply yields one idle team per round.
 */
export function roundRobinPairs(keys: string[], doubleLeg: boolean): [string, string][] {
  const teams = [...keys];

  if (teams.length < 2) return [];

  if (teams.length % 2 === 1) teams.push('');
  const n = teams.length;
  const rounds = n - 1;
  const out: [string, string][] = [];
  const ring = [...teams];

  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < n / 2; i += 1) {
      const a = ring[i];
      const b = ring[n - 1 - i];

      if (!a || !b) continue;
      out.push([a, b]);
    }

    // SAFETY: the ring keeps its length (pop plus re-insert) at n >= 2 for
    // every round, so pop() always returns a team key here.
    const last = ring.pop() as string;
    ring.splice(1, 0, last);
  }

  if (doubleLeg) {
    const first = [...out];

    for (const [a, b] of first) out.push([b, a]);
  }

  return out;
}
