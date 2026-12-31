import type { ScopeLine } from '@/shared/contract/tickets';

import type { OutsideScopeTold } from '../use-tickets-outside-scope';
import { lineKeyOf } from './place-key';

/** A line with its key and the number it has in the list; a weaker one has none. */
export interface ListedLine extends ScopeLine {
  key: string;
  number: number | null;
}

export function linesOf(told: OutsideScopeTold | null): { numbered: ListedLine[]; weaker: ListedLine[] } {
  if (told?.standing.kind !== 'lines') return { numbered: [], weaker: [] };
  const { lines, weaker } = told.standing;
  return {
    numbered: lines.map((line, at) => ({ ...line, key: lineKeyOf(line), number: at + 1 })),
    weaker: weaker.map((line) => ({ ...line, key: lineKeyOf(line), number: null })),
  };
}
