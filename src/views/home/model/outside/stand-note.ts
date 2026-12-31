import type { PlacedRow } from './lens-stand';

/** Why the chosen line is not seen as its sentence says, by the ids of the map; the names are given where it is shown. */
export type StandNote = { kind: 'why' } | { kind: 'sameDisc'; disc: string } | { kind: 'folded'; end: 'from' | 'to'; disc: string };

/** The first that holds: no line at all, both ends in one disc, an end inside another concept. */
export function standNote({ mapLine }: Pick<PlacedRow, 'mapLine'>, stands: ReadonlyMap<string, string>): StandNote | null {
  if (mapLine === null) return { kind: 'why' };
  const { from, to } = mapLine;
  const fromDisc = stands.get(from);
  const toDisc = to === null ? undefined : stands.get(to);
  if (fromDisc !== undefined && fromDisc === toDisc) return { kind: 'sameDisc', disc: fromDisc };
  if (fromDisc !== undefined && fromDisc !== from) return { kind: 'folded', end: 'from', disc: fromDisc };
  if (toDisc !== undefined && toDisc !== to) return { kind: 'folded', end: 'to', disc: toDisc };
  return null;
}

/** The line a press on a disc chooses: of those with an end on it the first, and none where one of them is chosen already. */
export function lineOnDisc(rows: readonly PlacedRow[], chosenKey: string, disc: string, stands: ReadonlyMap<string, string>): string | null {
  const on = rows.filter(({ mapLine }) => mapLine !== null && [mapLine.from, mapLine.to].some((end) => end !== null && (end === disc || stands.get(end) === disc)));
  return on.some(({ line }) => line.key === chosenKey) ? null : (on[0]?.line.key ?? null);
}
