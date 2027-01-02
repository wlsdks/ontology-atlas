import type { PlacedUnit, SheetPlaces } from './sheet-places';

export type SheetMove = 'up' | 'down' | 'left' | 'right' | 'first' | 'last';

/** The unit an arrow goes to: the next line of its column, or the nearest line of the next column. O(units). */
export function nextUnit(places: SheetPlaces, from: string, move: SheetMove): string | null {
  const at = places.units.get(from);
  if (!at) return null;
  const near = (units: readonly PlacedUnit[]): string | null =>
    units.reduce<PlacedUnit | null>((best, unit) => (best === null || Math.abs(unit.y - at.y) < Math.abs(best.y - at.y) ? unit : best), null)?.slug ?? null;
  const others = [...places.units.values()].filter((unit) => unit !== at);
  const inColumn = others.filter((unit) => unit.column === at.column);
  if (move === 'up') return near(inColumn.filter((unit) => unit.y < at.y));
  if (move === 'down') return near(inColumn.filter((unit) => unit.y > at.y));
  if (move === 'first' || move === 'last') {
    const byHeight = inColumn.sort((a, b) => a.y - b.y);
    const end = move === 'first' ? byHeight[0] : byHeight.at(-1);
    return end && (move === 'first' ? end.y < at.y : end.y > at.y) ? end.slug : null;
  }
  const step = move === 'right' ? 1 : -1;
  const beside = others.filter((unit) => unit.row === at.row && (unit.column - at.column) * step > 0);
  const nearest = beside.reduce((least, unit) => Math.min(least, Math.abs(unit.column - at.column)), Infinity);
  return near(beside.filter((unit) => Math.abs(unit.column - at.column) === nearest));
}
