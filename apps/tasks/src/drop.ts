/**
 * Where a dragged row lands: plain functions over row positions and IDs, so the drag in
 * `drag.ts` only measures and draws.
 */

/**
 * The gap the dragged row is over: how many of the other rows (their midpoints, top to bottom)
 * are above `y`, the dragged row's middle now.
 */
export function gapIndex(midpoints: readonly number[], y: number): number {
  let gap = 0;
  while (gap < midpoints.length && midpoints[gap] < y) gap++;
  return gap;
}

/**
 * The ready task a row dropped in a gap takes the place of (`moveNextTo`): `rows` are the list's
 * rows top to bottom (the dragged one included), `gap` counts the other rows above the drop and
 * `ready` says which rows are ready tasks (ticked and blocked rows are passed over). Moving up, the
 * target is the first ready row below the gap; moving down, the last ready row above it. Null
 * when the drop moves nothing. By ID, so the move is worked out against the project as stored
 * when its save's turn comes.
 */
export function dropTarget(
  rows: readonly string[],
  ready: ReadonlySet<string>,
  dragged: string,
  gap: number
): string | null {
  const readies = rows.filter((id) => ready.has(id));
  const from = readies.indexOf(dragged);
  if (from < 0) return null;
  const others = rows.filter((id) => id !== dragged);
  const below = others.slice(gap).find((id) => ready.has(id));
  if (below !== undefined && readies.indexOf(below) < from) return below;
  const above = others.slice(0, gap).findLast((id) => ready.has(id));
  if (above !== undefined && readies.indexOf(above) > from) return above;
  return null;
}
