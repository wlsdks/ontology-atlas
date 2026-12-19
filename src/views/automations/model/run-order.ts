import type { RoundPassEntry } from '@/entities/library-round';
import type { RunHistory } from '@/features/library-rounds';

const NO_LINES: readonly RoundPassEntry[] = [];

/** The lines a history holds. None also means it was not read: look at `status` before saying nothing ran. */
export function linesOf(history: RunHistory | undefined): readonly RoundPassEntry[] {
  return history?.status === 'read' ? history.entries : NO_LINES;
}

/**
 * Runs newest first by when they ended. The ledger is in append order, which is not run order
 * once a catch-up or a merged file lands an older run late. O(n log n).
 */
export function runsNewestFirst<Run extends { endedAt: string }>(entries: readonly Run[]): Run[] {
  return entries
    .map((entry, index) => ({ entry, index, endedMs: Date.parse(entry.endedAt) || 0 }))
    .sort((a, b) => b.endedMs - a.endedMs || b.index - a.index)
    .map(({ entry }) => entry);
}
