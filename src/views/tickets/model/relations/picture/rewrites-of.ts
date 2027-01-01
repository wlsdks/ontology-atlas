import type { Rewrite } from '@/shared/contract/tickets';
import type { PageOfTickets } from '@/shared/lib/tickets/use-tickets-over-time';

/** One ticket beside another, and the lines one of them changed of the other. */
export interface Changed {
  number: string;
  lines: number;
  /** Enough of them to be a line in the picture. */
  isDrawn: boolean;
}

export interface RewritesOf {
  /** The later ones that changed its code. */
  by: readonly Changed[];
  /** The earlier ones whose code it changed. */
  of: readonly Changed[];
}

const NONE: RewritesOf = { by: [], of: [] };

/** What each ticket changed of others and others of it, the most lines first. O(rewrites · log). */
export function rewritesIn(pages: readonly PageOfTickets[]): (number: string) => RewritesOf {
  const each = new Map<string, Rewrite>();
  for (const { told } of pages) for (const rewrite of told.rewrites) each.set(`${rewrite.later} ${rewrite.earlier}`, rewrite);
  const found = new Map<string, { by: Changed[]; of: Changed[] }>();
  const at = (number: string) => found.get(number) ?? found.set(number, { by: [], of: [] }).get(number)!;
  for (const { later, earlier, lines, isDrawn } of [...each.values()].sort((one, other) => other.lines - one.lines)) {
    at(earlier).by.push({ number: later, lines, isDrawn });
    at(later).of.push({ number: earlier, lines, isDrawn });
  }
  return (number) => found.get(number) ?? NONE;
}
