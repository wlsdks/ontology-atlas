/** A run of a list that gives way: `removed` items from `position` on leave, `rows` take their place. */
export interface Splice<Row> {
  position: number;
  removed: number;
  rows: readonly Row[];
}

/**
 * The splices that turn `held` into `next`, in order, each position one of `held`. Every item both
 * lists have in the same order stays, whatever moved around it, so one item moved is two splices.
 * O(held + next) when only a run changed, plus O(w log w) over the `w` items between the first and
 * the last change. `isSame` decides what stays; `keyOf` only finds the item to compare, so a key two
 * items share costs a longer answer, never a wrong one.
 */
export function splicesBetween<Item>(
  held: readonly Item[],
  next: readonly Item[],
  keyOf: (item: Item) => string,
  isSame: (held: Item, next: Item) => boolean,
): Splice<Item>[] {
  let start = 0;
  while (start < held.length && start < next.length && isSame(held[start]!, next[start]!)) start += 1;
  let heldEnd = held.length;
  let nextEnd = next.length;
  while (heldEnd > start && nextEnd > start && isSame(held[heldEnd - 1]!, next[nextEnd - 1]!)) {
    heldEnd -= 1;
    nextEnd -= 1;
  }
  if (start === heldEnd && start === nextEnd) return [];

  const heldAt = new Map<string, number>();
  for (let at = start; at < heldEnd; at += 1) heldAt.set(keyOf(held[at]!), at);
  const matches: [held: number, next: number][] = [];
  for (let at = start; at < nextEnd; at += 1) {
    const found = heldAt.get(keyOf(next[at]!));
    if (found !== undefined && isSame(held[found]!, next[at]!)) matches.push([found, at]);
  }

  const splices: Splice<Item>[] = [];
  let heldFrom = start;
  let nextFrom = start;
  for (const [heldKept, nextKept] of [...longestRising(matches), [heldEnd, nextEnd] as const]) {
    if (heldKept > heldFrom || nextKept > nextFrom) {
      splices.push({ position: heldFrom, removed: heldKept - heldFrom, rows: next.slice(nextFrom, nextKept) });
    }
    heldFrom = heldKept + 1;
    nextFrom = nextKept + 1;
  }
  return splices;
}

/** The most pairs whose first numbers rise strictly, in order (patience sorting), O(n log n). */
function longestRising(pairs: readonly [number, number][]): [number, number][] {
  /** Per length, the index of the pair that ends such a run lowest. */
  const ends: number[] = [];
  const before = new Array<number>(pairs.length);
  pairs.forEach(([value], at) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[ends[middle]!]![0] < value) low = middle + 1;
      else high = middle;
    }
    before[at] = low > 0 ? ends[low - 1]! : -1;
    ends[low] = at;
  });
  const rising: [number, number][] = [];
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at]!) rising.push(pairs[at]!);
  return rising.reverse();
}
