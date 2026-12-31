import type { ScopeLine } from '@/shared/contract/tickets';

/** What a ticket for a line can ask for. */
export type LineAct = 'putOnMap' | 'link' | 'takeApart';

/** So many of the tickets behind a line are named in its ticket; Rust picks them. */
export const NAMED_BEHIND = 20;

/** Named by what is missing: the place that changed too has no concept, or no relation. Without a map neither can be told. */
export const actsOn = ({ to }: Pick<ScopeLine, 'to'>, hasMap: boolean): LineAct[] =>
  hasMap ? [to.kind === 'folder' ? 'putOnMap' : 'link', 'takeApart'] : ['takeApart'];
