export interface TreemapItem<T> {
  /** Area weight; a negative value counts as zero. */
  value: number;
  /** Breaks ties between equal values, so the same input always lays out the same way. */
  key: string;
  data: T;
}

export interface TreemapRect<T> {
  item: TreemapItem<T>;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Largest value first, ties by key: the order both layouts below place items in. */
export function compareTreemapItems(a: TreemapItem<unknown>, b: TreemapItem<unknown>): number {
  return weightOf(b) - weightOf(a) || compareKeys(a.key, b.key);
}

/**
 * A binary-partition treemap: items sorted by value (largest first, ties by key), the list cut where
 * its running sum lands nearest half, the longer side of the box cut in that proportion, both halves
 * laid out the same way. Every rect's area is its share of the box. It bounds no aspect ratio: one
 * value that dwarfs another still gets a sliver, so a reader-facing map fits with `fitTreemap`.
 * O(n log n): the sort, then one binary search per cut over prefix sums.
 */
export function binaryTreemap<T>(items: readonly TreemapItem<T>[], box: Box): TreemapRect<T>[] {
  return partitionInOrder([...items].sort(compareTreemapItems), box);
}

/** The binary partition of `ordered` as given, without sorting: a fold item stays last. O(n log n). */
function partitionInOrder<T>(ordered: readonly TreemapItem<T>[], box: Box): TreemapRect<T>[] {
  if (ordered.length === 0) return [];
  const allZero = ordered.every((item) => weightOf(item) === 0);
  const prefix = [0];
  for (const item of ordered) prefix.push(prefix[prefix.length - 1] + (allZero ? 1 : weightOf(item)));

  const rects: TreemapRect<T>[] = [];
  const place = (start: number, end: number, area: Box) => {
    if (end - start === 1) {
      rects.push({ item: ordered[start], ...area });
      return;
    }
    const total = prefix[end] - prefix[start];
    const cut = balancedCut(prefix, start, end);
    const share = total > 0 ? (prefix[cut] - prefix[start]) / total : (cut - start) / (end - start);
    if (area.width >= area.height) {
      const leftWidth = area.width * share;
      place(start, cut, { ...area, width: leftWidth });
      place(cut, end, { ...area, x: area.x + leftWidth, width: area.width - leftWidth });
    } else {
      const topHeight = area.height * share;
      place(start, cut, { ...area, height: topHeight });
      place(cut, end, { ...area, y: area.y + topHeight, height: area.height - topHeight });
    }
  };
  place(0, ordered.length, box);
  return rects;
}

/**
 * Inner sides of a rect laid edge to edge inside `bounds` step back half of `gapPx` each, so
 * neighbours sit `gapPx` apart while the outer edges stay flush. Edges are rounded independently,
 * so every gap is the same whole number of pixels.
 */
export function insetForGap(rect: Box, bounds: Box, gapPx: number): Box {
  const half = gapPx / 2;
  const tolerance = 0.5;
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const left = Math.round(rect.x > bounds.x + tolerance ? rect.x + half : rect.x);
  const top = Math.round(rect.y > bounds.y + tolerance ? rect.y + half : rect.y);
  const rightEdge = Math.round(right < bounds.x + bounds.width - tolerance ? right - half : right);
  const bottomEdge = Math.round(bottom < bounds.y + bounds.height - tolerance ? bottom - half : bottom);
  return { x: left, y: top, width: Math.max(0, rightEdge - left), height: Math.max(0, bottomEdge - top) };
}

function weightOf(item: TreemapItem<unknown>): number {
  return Number.isFinite(item.value) && item.value > 0 ? item.value : 0;
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The cut in (start, end) whose left sum lands nearest half, as d3's `treemapBinary` picks it:
 * the first cut reaching half, or the one before it when that one is nearer. Never empty on either side.
 */
function balancedCut(prefix: readonly number[], start: number, end: number): number {
  // A run of zeros has no half to find: halve it by count, or it recurses once per item.
  if (prefix[end] === prefix[start]) return (start + end) >> 1;
  const half = prefix[start] + (prefix[end] - prefix[start]) / 2;
  let low = start + 1;
  let high = end - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (prefix[middle] >= half) high = middle;
    else low = middle + 1;
  }
  const previousIsNearer = low - 1 > start && half - prefix[low - 1] < prefix[low] - half;
  return previousIsNearer ? low - 1 : low;
}

/** The smallest box an item may be drawn in. */
export interface TreemapFloor {
  width: number;
  height: number;
}

export interface FittedRect<T> {
  item: TreemapItem<T>;
  /** The rect after `insetForGap`, as it is drawn. */
  box: Box;
}

export interface FittedTreemap<T> {
  rects: FittedRect<T>[];
  /** The items the fold item stands in for, in layout order; empty when everything fits. */
  hidden: TreemapItem<T>[];
}

/**
 * The binary treemap of the largest `k` items plus one fold item standing in for the rest, with `k`
 * as large as lets every drawn rect, gaps taken, meet `floor`. The fold item is `fold(hidden)`, valued
 * by the caller (at the hidden items' sum, to keep area true), always holds two or more items, and is
 * laid out last whatever its value, so the largest drawn item keeps the first corner.
 * Feasibility is nearly monotone in `k`, so `k` is binary-searched, then verified and stepped down
 * until it holds: O(n log² n) when monotone, O(n² log n) at worst. With nothing feasible, every item
 * folds into one rect filling `box`.
 */
export function fitTreemap<T>(
  items: readonly TreemapItem<T>[],
  box: Box,
  { floor, gapPx, fold }: { floor: TreemapFloor; gapPx: number; fold: (hidden: readonly TreemapItem<T>[]) => TreemapItem<T> },
): FittedTreemap<T> {
  const sorted = [...items].sort(compareTreemapItems);
  const count = sorted.length;
  if (count === 0) return { rects: [], hidden: [] };
  // Kept counts a fold may leave: a fold of one item would only rename it.
  const candidates = [...Array.from({ length: Math.max(0, count - 1) }, (_, kept) => kept), count];
  const attempts = new Map<number, FittedTreemap<T> | null>();
  const attempt = (kept: number): FittedTreemap<T> | null => {
    const known = attempts.get(kept);
    if (known !== undefined) return known;
    const hidden = sorted.slice(kept);
    const laid = kept === count ? sorted : [...sorted.slice(0, kept), fold(hidden)];
    const rects = partitionInOrder(laid, box).map((rect) => ({ item: rect.item, box: insetForGap(rect, box, gapPx) }));
    const fits = rects.every((rect) => rect.box.width >= floor.width && rect.box.height >= floor.height);
    const result = fits ? { rects, hidden: kept === count ? [] : hidden } : null;
    attempts.set(kept, result);
    return result;
  };
  let low = 0;
  let high = candidates.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (attempt(candidates[middle])) low = middle;
    else high = middle - 1;
  }
  for (let index = low; index > 0; index -= 1) {
    const fitted = attempt(candidates[index]);
    if (fitted) return fitted;
  }
  const fitted = attempt(candidates[0]);
  if (fitted) return fitted;
  const kept = candidates[0];
  const laid = kept === count ? sorted : [...sorted.slice(0, kept), fold(sorted.slice(kept))];
  return {
    rects: partitionInOrder(laid, box).map((rect) => ({ item: rect.item, box: insetForGap(rect, box, gapPx) })),
    hidden: kept === count ? [] : sorted.slice(kept),
  };
}
