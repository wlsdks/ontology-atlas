/**
 * Splits `count` blocks into the fewest rows that hold at most `perRow` each, balanced so no row
 * is left with one orphan while another is full: 4 blocks at 3 per row become 2 + 2. O(rows).
 */
export function balanceRowSizes(count: number, perRow: number): number[] {
  if (count <= 0) return [];
  const capacity = Math.max(1, Math.floor(perRow));
  const rows = Math.ceil(count / capacity);
  const base = Math.floor(count / rows);
  const larger = count % rows;
  return Array.from({ length: rows }, (_, index) => base + (index < larger ? 1 : 0));
}

/** How many blocks of at least `minWidthPx` fit side by side in `widthPx`, `gapPx` apart. */
export function blocksPerRow(widthPx: number, minWidthPx: number, gapPx: number): number {
  if (widthPx <= 0 || minWidthPx <= 0) return 1;
  return Math.max(1, Math.floor((widthPx + gapPx) / (minWidthPx + gapPx)));
}

/** Cuts `items` into consecutive rows of the given sizes, keeping their order. */
export function chunkBySizes<T>(items: readonly T[], sizes: readonly number[]): T[][] {
  const rows: T[][] = [];
  let start = 0;
  for (const size of sizes) {
    rows.push(items.slice(start, start + size));
    start += size;
  }
  return rows;
}
