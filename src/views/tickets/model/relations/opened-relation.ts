import type { KeepsBeingLeft, LeftGroup, Part } from '@/shared/contract/tickets';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { linesOf, type ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import { keyOf } from '@/shared/lib/tickets/relations/place-key';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';

/** The one thing the tab has open. */
export type OpenedRelation = { kind: 'line'; key: string; line: ListedLine } | { kind: 'part'; key: string; part: Part } | { kind: 'group'; key: string; group: LeftGroup };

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
