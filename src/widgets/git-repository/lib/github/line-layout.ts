/** A column narrower than this has smaller marks and rows of two columns. */
export const SLIM_UNDER = 520;
const STEP = 40;
const SLIM_STEP = 36;
const MOST_COMMITS = 36;
const LEAST_COMMITS = 4;

/** How many commits the line has room for. */
export const commitsOnLine = (room: number, isSlim: boolean, known: number): number =>
  Math.min(known, MOST_COMMITS, Math.max(LEAST_COMMITS, Math.floor(room / (isSlim ? SLIM_STEP : STEP))));

/** A left day word gives way to the next one within so many commits. */
const DAY_ROOM = 3;

/** Of commits from the oldest to the newest, those with a word over them: the first of each day. */
export function firstOfDays(days: readonly string[]): number[] {
  const firsts = days.flatMap((day, index) => (index === 0 || days[index - 1] !== day ? [index] : []));
  return firsts.filter((index, at) => !(firsts[at + 1] !== undefined && firsts[at + 1]! - index < DAY_ROOM));
}

const FLAG_LEAD = 10;
const BETWEEN_FLAGS = 16;
/** Right of the last step the line's ground goes on for so much. */
const RIGHT_PADDING = 16;
export const FLAG_ROW_HEIGHT = 26;

export interface FlagSeat {
  left: number;
  width: number;
  row: number;
  /** From the flag's left edge to the stem over it. */
  stem: number;
  /** Its words stand left of its name. */
  isTurned: boolean;
}

/** Where each flag stands under the line: on its commit at `x`, and in a row where it keeps clear of the others. */
export function seatFlags(flags: readonly { x: number; width: number }[], total: number): FlagSeat[] {
  const rowsEnd: number[] = [];
  const seats = new Array<FlagSeat>(flags.length);
  const wide = flags.map(({ width }) => Math.min(width, total));
  const placed = flags.map(({ x }, index) => {
    const width = wide[index]!;
    const isTurned = x - FLAG_LEAD + width > total + RIGHT_PADDING;
    const wanted = isTurned ? x + FLAG_LEAD - width : x - FLAG_LEAD;
    return { index, x, width, isTurned, left: Math.max(0, wanted) };
  });
  for (const { index, x, width, isTurned, left } of placed.sort((a, b) => a.left - b.left)) {
    const free = rowsEnd.findIndex((end) => end + BETWEEN_FLAGS <= left);
    const row = free === -1 ? rowsEnd.length : free;
    rowsEnd[row] = left + width;
    seats[index] = { left, width, row, stem: x - left, isTurned };
  }
  return seats;
}
