import type { TicketsReadSoFar, TicketsUnread } from '@/shared/contract/tickets';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';

/** A line as a row, with what the map as it is now can draw of it. */
export interface LensRow {
  line: ListedLine;
  /** The scope is a concept of the map, so a line begins at it. */
  isDrawn: boolean;
  /** The other place is one too; else the line ends short of it. */
  isToOnMap: boolean;
}

/** The one thing the list says. */
export type LensStand =
  | { kind: 'reading'; progress: TicketsReadSoFar | null }
  /** The numbered lines, and the weaker one the lens was opened for. */
  | { kind: 'lines'; told: OutsideScopeTold; rows: readonly LensRow[]; weaker: LensRow | null; chosen: LensRow }
  | { kind: 'told'; told: OutsideScopeTold }
  | { kind: 'map-unread'; told: OutsideScopeTold }
  | { kind: 'unread'; why: TicketsUnread }
  | { kind: 'folder-gone'; project: string };

/** Why the chosen line is not seen as the row says it; `disc` is the name of the concept that holds an end. */
export type LensNote = { kind: 'why' } | { kind: 'sameDisc'; disc: string } | { kind: 'folded'; end: string; disc: string };
