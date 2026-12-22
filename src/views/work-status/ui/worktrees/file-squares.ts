import type { ChangedFile } from '@/shared/lib/work-status/tauri-work-status';

export const SQUARE = 7;
export const PITCH = 11;
export const MOST_LINES = 3;
/** A file written this recently glows. */
const JUST_CHANGED_MS = 60_000;

export interface SquareLayout {
  perLine: number;
  /** Squares drawn; the count beside them says how many there are. */
  shown: number;
  lines: number;
}

export function squareLayout(count: number, width: number): SquareLayout {
  const perLine = Math.max(1, Math.floor((width + PITCH - SQUARE) / PITCH));
  const shown = Math.min(count, perLine * MOST_LINES);
  return { perLine, shown, lines: Math.ceil(shown / perLine) };
}

/** How many of the squares, newest first, glow. `files` come last changed first. */
export function justChanged(files: readonly ChangedFile[], nowMs: number): number {
  return files.filter(({ changedAt }) => changedAt !== null && nowMs - changedAt * 1000 < JUST_CHANGED_MS).length;
}
