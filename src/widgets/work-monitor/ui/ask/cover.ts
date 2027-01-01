const KEEP = 10;
const KEEP_FOR_A_QUESTION = 22;
const LEAST_ROWS = 4;

/**
 * Rows of the terminal that stay below a file. All but one of the questions seen in real work fit the larger
 * number, kept while the agent asks and while the terminal has the keyboard: a background job that ends can wake
 * a finished agent, and Atlas learns of its question seconds later.
 */
export const rowsKept = (mayBeAsked: boolean): number => (mayBeAsked ? KEEP_FOR_A_QUESTION : KEEP);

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
