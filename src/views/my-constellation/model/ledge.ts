/** What of the year is on view, from the left of its first week. */
export interface View {
  left: number;
  right: number;
}

/** Half of Moru, who ends where the first and the last week do. */
const MORU_HALF = 24;
/** The scroller fades what it cuts, so he stands clear of that edge. */
const FADED = 24;
const WORDS_FROM_MORU = 34;

/** Where Moru stands for a week whose middle is at `middle`, whole in the year and in what is on view. */
export function standingX(middle: number, yearWidth: number, view: View): number {
  const least = Math.max(MORU_HALF, view.left + FADED + MORU_HALF);
  const most = Math.min(yearWidth - MORU_HALF, view.right - FADED - MORU_HALF);
  return Math.max(least, Math.min(most, middle));
}

export type WordsSide = 'left' | 'right';

/** Away from where he comes; the side he stands on already when he need not move. */
export const sideFor = (fromX: number, toX: number, before: WordsSide): WordsSide => (toX < fromX ? 'left' : toX > fromX ? 'right' : before);

/** Which side of him the words take and how wide they may be there: `side` where they fit, else the other, else the wider one, `isTight`. */
export function roomForWords(moruX: number, width: number, side: WordsSide, view: View): { side: WordsSide; room: number; isTight: boolean } {
  const rooms = { left: moruX - WORDS_FROM_MORU - (view.left + FADED), right: view.right - FADED - (moruX + WORDS_FROM_MORU) };
  const other: WordsSide = side === 'left' ? 'right' : 'left';
  const fitting = [side, other].find((one) => rooms[one] >= width);
  const taken = fitting ?? (rooms.left > rooms.right ? 'left' : 'right');
  return { side: taken, room: Math.floor(rooms[taken]), isTight: fitting === undefined };
}

/** The left edge of words `width` wide on `side` of him. */
export const wordsLeft = (moruX: number, width: number, side: WordsSide): number => (side === 'left' ? moruX - WORDS_FROM_MORU - width : moruX + WORDS_FROM_MORU);
