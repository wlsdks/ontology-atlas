import type { LeftGroup, LeftInTicket } from '@/shared/contract/tickets';

/** A line that still stands open, with the group of what is left again and again that it belongs to. */
export type OpenLeft = LeftInTicket & { again: LeftGroup | null };

/** O(lines + lines of all groups). */
export function leftLines(ticket: string, left: readonly LeftInTicket[], groups: readonly LeftGroup[]): { open: OpenLeft[]; settled: LeftInTicket[] } {
  const groupOf = new Map(groups.flatMap((group) => group.lines.filter((line) => line.ticket === ticket).map(({ line }) => [line, group] as const)));
  return {
    open: left.filter(({ settled }) => settled === null).map((line) => ({ ...line, again: groupOf.get(line.line) ?? null })),
    settled: left.filter(({ settled }) => settled !== null),
  };
}
