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

/** A terminal this low, as one of two that stand one over the other, has no room for the card and rows that say anything. */
const LOW_ROWS = 20;

/** Whether the card takes the whole place of a low terminal: with the rows that are kept elsewhere nothing of it could be answered. */
export const takesWholePlace = ({ head, body, foot, rowHeight, rows, keep }: CoverSizes): boolean => rows < LOW_ROWS && head + body + foot > (rows - keep) * rowHeight;

/** Whole rows of the terminal under the file, so none is cut in half. */
export function coveredRows({ head, body, foot, rowHeight, rows, keep }: CoverSizes): number {
  return Math.max(LEAST_ROWS, Math.min(Math.ceil((head + body + foot) / rowHeight), rows - keep));
}

/** Whole lines of the file; what is left over joins its foot. */
export const textHeight = (height: number, head: number, foot: number, lineHeight: number): number => Math.max(1, Math.floor((height - head - foot) / lineHeight)) * lineHeight;
