import type { KeepsBeingLeft, LeftGroup, Part, ScopeLine, TicketsOutsideScopeOutput } from '@/shared/contract/tickets';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';

import { keyOf, lineKeyOf } from './place-key';

export type OutsideScopeTold = Extract<TicketsOutsideScopeOutput, { kind: 'told' }>;

/** A line with its key and the number it has in the list; a weaker one has none. */
export interface ListedLine extends ScopeLine {
  key: string;
  number: number | null;
}

/** The one thing the tab has open. */
export type OpenedRelation = { kind: 'line'; key: string; line: ListedLine } | { kind: 'part'; key: string; part: Part } | { kind: 'group'; key: string; group: LeftGroup };

/** `settling` are the weaker lines a ticket is on, or was until few came since: they stand in sight. */
export function linesOf(told: OutsideScopeTold | null): { numbered: ListedLine[]; settling: ListedLine[]; weaker: ListedLine[]; calmer: ListedLine[] } {
  const { lines, weaker } = told?.standing.kind === 'lines' ? told.standing : { lines: [], weaker: [] };
  return {
    numbered: lines.map((line, at) => ({ ...line, key: lineKeyOf(line), number: at + 1 })),
    settling: weaker.filter(isSettling).map(unnumbered),
    weaker: weaker.filter((line) => !isSettling(line)).map(unnumbered),
    calmer: (told?.calmer ?? []).map(unnumbered),
  };
}

const isSettling = ({ work }: ScopeLine) => work.kind === 'on-it' || (work.kind === 'since' && work.barred === 'too-few-since');
const unnumbered = (line: ScopeLine): ListedLine => ({ ...line, key: lineKeyOf(line), number: null });

/**
 * What the address names, where the answer has it: a line or a part that is gone, and a group that was settled,
 * leave nothing open. The older address `view=left-again` meant the groups, so it opens the first of them where it names none.
 */
export function openedRelation({ line, part, about, view }: TicketsSearch, told: OutsideScopeTold | null, { groups }: KeepsBeingLeft): OpenedRelation | null {
  if (line !== undefined) {
    const { numbered, settling, weaker, calmer } = linesOf(told);
    const found = [...numbered, ...settling, ...weaker, ...calmer].find(({ key }) => key === line);
    return found ? { kind: 'line', key: line, line: found } : null;
  }
  if (part !== undefined) {
    // While tickets are shown one by one no part can be opened, so none is called open.
    const parts = told && PARTS_SHOWN.has(told.standing.kind) ? told.parts : [];
    const found = parts.find(({ place }) => keyOf(place) === part);
    return found ? { kind: 'part', key: part, part: found } : null;
  }
  const group = about === undefined && view === 'left-again' ? groups[0] : groups.find((each) => each.about === about);
  return group ? { kind: 'group', key: group.about, group } : null;
}

const PARTS_SHOWN: ReadonlySet<OutsideScopeTold['standing']['kind']> = new Set(['lines', 'no-line', 'too-many-without-scope']);

/** The keys of the address that name what is open here. */
export type OpenedAddress = Pick<TicketsSearch, 'line' | 'part' | 'about'>;

export const addressOfOpened = (kind: OpenedRelation['kind'], key: string): OpenedAddress => ({ [kind === 'group' ? 'about' : kind]: key });
