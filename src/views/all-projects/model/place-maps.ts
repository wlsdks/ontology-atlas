/** How the small maps stand on the screen. */
export interface MapPlaces {
  columns: number;
  rowHeight: number;
  /** Both sides of the square a map is drawn in. */
  mapSize: number;
  /** Kept for the words of every map alike, so the names of a row stand on one line. */
  wordsHeight: number;
  /** So many that a name is small and only what matters is said under it. */
  isDense: boolean;
}

const DENSE_FROM = 21;
/** A row is about this much lower than it is wide. */
const ROW_SHARE = 0.72;
const LEAST = { roomy: { row: 168, map: 72 }, dense: { row: 96, map: 40 } };
/** A few fill the window; a map is still drawn whole, with its words near it. */
const MOST = { row: 520, map: 360 };
/** What stands under a map: its name, and what it does. */
const WORDS = { roomy: 60, dense: 34 };
/** Between a map, its words and the next row. */
const AIR = 8;
const NARROWEST = { roomy: 168, dense: 112 };

/** Fills `width` x `height` with `count` maps; more than fit there are scrolled to. O(1). */
export function placeMaps(count: number, width: number, height: number): MapPlaces {
  const isDense = count >= DENSE_FROM;
  const size = isDense ? 'dense' : 'roomy';
  const most = Math.max(1, Math.floor(width / NARROWEST[size]));
  const balanced = Math.ceil(Math.sqrt((count * width) / Math.max(1, height) * ROW_SHARE));
  const columns = Math.max(1, Math.min(count, most, balanced));
  const rows = Math.ceil(count / columns);
  const rowHeight = Math.floor(Math.min(MOST.row, Math.max(LEAST[size].row, height / Math.max(1, rows))));
  const mapSize = Math.floor(Math.min(MOST.map, (width / columns) * 0.8, rowHeight - WORDS[size] - AIR));
  return { columns, rowHeight, mapSize: Math.max(LEAST[size].map, mapSize), wordsHeight: WORDS[size], isDense };
}
