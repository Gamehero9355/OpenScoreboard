/**
 * Host-set order of a group table.
 *
 * The Results tab lets the admin move a team up or down. A stored order is
 * honoured only while it names every team of the group exactly once: a stale
 * order left over after a roster change is ignored instead of hiding a row or
 * bringing back a removed team.
 */
export function isValidGroupOrder(
  teamIds: readonly string[],
  order: readonly string[] | null | undefined,
): order is string[] {
  if (!order || teamIds.length === 0 || order.length !== teamIds.length) return false;

  const members = new Set(teamIds);
  const seen = new Set<string>();

  for (const id of order) {
    if (!members.has(id) || seen.has(id)) return false;
    seen.add(id);
  }

  return true;
}

/** Sort table rows by a validated host order and renumber their ranks. */
export function applyGroupOrder<T extends { teamId: string; rank: number }>(rows: T[], order: string[]): T[] {
  const position = new Map(order.map((teamId, index) => [teamId, index]));

  rows.sort((a, b) => (position.get(a.teamId) ?? 0) - (position.get(b.teamId) ?? 0));
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });

  return rows;
}
