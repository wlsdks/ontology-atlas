import type { ScopeLine } from '@/shared/contract/tickets';

import type { OutsideScopeTold } from '../use-tickets-outside-scope';
import { lineKeyOf } from './place-key';

/** A line with its key and the number it has in the list; only the numbered ones have one. */
export interface ListedLine extends ScopeLine {
  key: string;
  number: number | null;
}

export interface ListedLines {
  numbered: ListedLine[];
  /** The weaker lines a ticket is on, or was until few came since: they stand in sight. */
  settling: ListedLine[];
  weaker: ListedLine[];
  calmer: ListedLine[];
  beyond: number;
}

export function linesOf(told: OutsideScopeTold | null): ListedLines {
  const { lines, weaker, beyond } = told?.standing.kind === 'lines' ? told.standing : { lines: [], weaker: [], beyond: 0 };
  return {
    beyond,
    numbered: lines.map((line, at) => ({ ...line, key: lineKeyOf(line), number: at + 1 })),
    settling: weaker.filter(isSettling).map(unnumbered),
    weaker: weaker.filter((line) => !isSettling(line)).map(unnumbered),
    calmer: (told?.calmer ?? []).map(unnumbered),
  };
}

export const isCalmer = ({ work }: ScopeLine) => work.kind === 'since' && work.barred === 'calmer';

const isSettling = ({ work }: ScopeLine) => work.kind === 'on-it' || (work.kind === 'since' && work.barred === 'too-few-since');
const unnumbered = (line: ScopeLine): ListedLine => ({ ...line, key: lineKeyOf(line), number: null });
