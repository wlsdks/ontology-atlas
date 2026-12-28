/** As many columns as leave each tile the room its longest name needs; the page's width picks one of these. */
type WallColumns = 3 | 6 | 9 | 11;
/** Fewer matches than one row holds stand side by side at a tile's own width. */
const ONE_ROW = 6;

export interface WallShape {
  isFew: boolean;
  /** The rows of the wall, and how many places its last tile spans, for each number of columns. */
  byColumns: Record<WallColumns, { rows: number; lastSpan: number }>;
}

/** The wall of so many agents and one more tile, which takes the places left on the last row when they are one or two. */
export function wallShapeOf(agents: number): WallShape {
  const shapeOf = (columns: number) => {
    const free = columns - (agents % columns);
    return { rows: Math.ceil((agents + 1) / columns), lastSpan: free === 2 ? 2 : 1 };
  };
  return { isFew: agents < ONE_ROW, byColumns: { 3: shapeOf(3), 6: shapeOf(6), 9: shapeOf(9), 11: shapeOf(11) } };
}
