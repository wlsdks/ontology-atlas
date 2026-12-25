const KEEP = 10;
const KEEP_WHILE_ASKED = 22;
const LEAST_ROWS = 4;

/** Rows of the terminal that stay below a file. All but one of the questions seen in real work fit the larger number. */
export const rowsKept = (asks: boolean): number => (asks ? KEEP_WHILE_ASKED : KEEP);

export interface CoverSizes {
  head: number;
  body: number;
  foot: number;
  rowHeight: number;
  rows: number;
  keep: number;
}

/** Whole rows of the terminal under the file, so none is cut in half. */
export function coveredRows({ head, body, foot, rowHeight, rows, keep }: CoverSizes): number {
  return Math.max(LEAST_ROWS, Math.min(Math.ceil((head + body + foot) / rowHeight), rows - keep));
}

/** Whole lines of the file; what is left over joins its foot. */
export const textHeight = (height: number, head: number, foot: number, lineHeight: number): number => Math.max(1, Math.floor((height - head - foot) / lineHeight)) * lineHeight;
