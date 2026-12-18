import type { PositionSet } from './validation-protocol';

const PLACES_PER_DIGIT = 4;

/** Whether `set` keeps the item at `position` of the list it was made over. */
export function isInSet(set: PositionSet, position: number): boolean {
  const digit = Number.parseInt(set[Math.floor(position / PLACES_PER_DIGIT)] ?? '0', 16);
  return ((digit >> (position % PLACES_PER_DIGIT)) & 1) === 1;
}

/** The slugs of the documents `set` keeps, in their order. O(documents). */
export function slugsInSet(set: PositionSet, docs: ReadonlyArray<{ slug: string }>): Set<string> {
  return new Set(docs.filter((_, position) => isInSet(set, position)).map((doc) => doc.slug));
}
