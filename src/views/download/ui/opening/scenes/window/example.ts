/** The invented job this scene shows: a shop's repository, its files, commands and figures. */

export const REPOSITORY = 'shop';
export const AGENT = 'Claude Code';
export const BRANCH = 'free-shipping';

export interface FileEdit {
  path: string;
  name: string;
  added: number;
  removed: number;
}

/** The files the agent changes, in the order it changes them. */
export const EDITS: readonly FileEdit[] = [
  { path: 'src/coupon.mjs', name: 'coupon.mjs', added: 1, removed: 1 },
  { path: 'src/total.mjs', name: 'total.mjs', added: 2, removed: 1 },
  { path: 'src/total.test.mjs', name: 'total.test.mjs', added: 4, removed: 0 },
];

export const FILE_READ_FIRST = EDITS[1]!;
export const FILE_LEFT_OUT = 'history.mjs';
export const TEST_COMMAND = 'pnpm test';
export const MINUTES_TAKEN = 18;

/** What the other two jobs in the list are running. */
export const STOCK_COMMAND = 'rg -n stock src';
export const PHONE_COMMAND = 'pnpm vitest run orders';

export const addedLines = (count: number) => `+${count}`;
export const removedLines = (count: number) => `−${count}`;

/** The lines added and removed once the first `files` edits are made. */
export function linesAfter(files: number): { added: number; removed: number } {
  const made = EDITS.slice(0, files);
  return { added: made.reduce((sum, edit) => sum + edit.added, 0), removed: made.reduce((sum, edit) => sum + edit.removed, 0) };
}
