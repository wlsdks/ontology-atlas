/** Ports a row names one under another; the rest are a count. */
export const SHOWN_PORTS = 8;

/** Px of a row that holds its two lines and no air beyond. */
const ROW_MIN = 46;
/** Px of a line of the ports column, two of which fit in every row. */
export const PORT_LINE = 20;
const LINES_IN_ROW = 2;
/** Under this a row has no room for a question of more than one line below its first. */
const LOW_ROW = 56;

/** Px a row with `ports` ports is taller than the others. */
export function extraHeight(ports: number): number {
  const lines = Math.min(ports, SHOWN_PORTS) + (ports > SHOWN_PORTS ? 1 : 0);
  return Math.max(0, lines - LINES_IN_ROW) * PORT_LINE;
}

/** The height every row takes so the list ends inside `room` px, between `ROW_MIN` and `tallest`. */
export function portRowHeight(room: number, tallest: number, portsOfRows: readonly number[]): number {
  if (portsOfRows.length === 0) return tallest;
  const extra = portsOfRows.reduce((sum, ports) => sum + extraHeight(ports), 0);
  return Math.max(ROW_MIN, Math.min(tallest, Math.floor((room - extra) / portsOfRows.length)));
}

export const isLowRow = (height: number): boolean => height < LOW_ROW;
