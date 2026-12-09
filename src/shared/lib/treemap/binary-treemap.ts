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

/**
 * A binary-partition treemap: items sorted by value (largest first, ties by key), the list cut where
 * its running sum lands nearest half, the longer side of the box cut in that proportion, both halves
 * laid out the same way. Every rect's area is its share of the box; unlike a squarified layout it
 * leaves no trailing slivers. O(n log n): the sort, then one binary search per cut over prefix sums.
 */
export function binaryTreemap<T>(items: readonly TreemapItem<T>[], box: Box): TreemapRect<T>[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => weightOf(b) - weightOf(a) || compareKeys(a.key, b.key));
  const allZero = sorted.every((item) => weightOf(item) === 0);
  const prefix = [0];
  for (const item of sorted) prefix.push(prefix[prefix.length - 1] + (allZero ? 1 : weightOf(item)));

  const rects: TreemapRect<T>[] = [];
  const place = (start: number, end: number, area: Box) => {
    if (end - start === 1) {
      rects.push({ item: sorted[start], ...area });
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
  place(0, sorted.length, box);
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
