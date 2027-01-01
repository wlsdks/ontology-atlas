/** Air, px, between the inspector seat's lower edge and the glyphs of a line it does not cover. */
export const SEAT_EDGE_AIR_PX = 2;

export interface LineBox {
  top: number;
  bottom: number;
}

/**
 * Where a panel laid over a column may end: at `edge` unless that cuts through a line of the column
 * or comes nearer than the air to the next one, then past that line by the air, so the panel covers
 * a line whole or leaves it whole. Lines in px on the edge's axis; O(n log n) for the sort.
 */
export function seatEdgeClear(edge: number, lines: readonly LineBox[], air = SEAT_EDGE_AIR_PX): number {
  let clear = edge;
  for (const line of [...lines].sort((a, b) => a.top - b.top)) {
    if (line.bottom <= clear || line.top >= clear + air) continue;
    clear = line.bottom + air;
  }
  return clear;
}

/**
 * Where a panel `height` tall stands in a column, from the column's top: where it `stood` while that is on
 * view, else the nearest place that shows its head and, if the view holds it, its foot. Near the column's
 * end it ends with the column. Lengths in px; `view` is what is on view of the column's axis.
 */
export function seatTopInView({ stood, height, columnHeight, view }: { stood: number; height: number; columnHeight: number; view: LineBox }): number {
  const shown = Math.max(view.top, Math.min(stood, view.bottom - height));
  return Math.max(0, Math.min(shown, Math.max(view.top, columnHeight - height)));
}
