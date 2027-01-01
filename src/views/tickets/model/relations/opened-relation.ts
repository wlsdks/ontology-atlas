import type { KeepsBeingLeft, LeftGroup } from '@/shared/contract/tickets';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { linesOf, type ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';

/** The one line or label the panel has open. */
export type OpenedRelation = { kind: 'line'; key: string; line: ListedLine } | { kind: 'group'; key: string; group: LeftGroup };

/**
 * What the address names, where the answer has it: a line that is gone and a group that was settled leave nothing open. The older address `view=left-again` meant the groups, so it opens the first of them where it names none.
 */
export function openedRelation({ line, about, view }: TicketsSearch, told: OutsideScopeTold | null, { groups }: KeepsBeingLeft): OpenedRelation | null {
  if (line !== undefined) {
    const { numbered, settling, weaker, calmer } = linesOf(told);
    const found = [...numbered, ...settling, ...weaker, ...calmer].find(({ key }) => key === line);
    return found ? { kind: 'line', key: line, line: found } : null;
  }
  const group = about === undefined && view === 'left-again' ? groups[0] : groups.find((each) => each.about === about);
  return group ? { kind: 'group', key: group.about, group } : null;
}

/** The keys of the address that name what is open here. */
export type OpenedAddress = Pick<TicketsSearch, 'ticket' | 'line' | 'about'>;
