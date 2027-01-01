import type { Crossings } from './crossings';
import type { Standing, TrackedLine } from './line-tracks';
import { MOST_LINE_PX } from './measures';
import type { Join, PictureTicket } from './picture-ticket';

/** A line leads past one column at most. */
const MOST_COLUMNS_APART = 2;

/** A picture that was drawn with lines for the joins that are asked about. */
export interface DrawnWithLines {
  standingOf: ReadonlyMap<PictureTicket, Standing>;
  columnOf: ReadonlyMap<PictureTicket, number>;
  crossings: Crossings;
  lines: readonly TrackedLine[];
}

/** From the foot of the later ticket's full paper down to the top of the earlier one. */
const isInReach = ({ later, earlier }: Join, standingOf: DrawnWithLines['standingOf']): boolean => standingOf.get(earlier)!.top - standingOf.get(later)!.top - standingOf.get(later)!.paperPx <= MOST_LINE_PX;

/** Of `joins`, those whose ends are not too far apart to be seen at once. */
export const joinsInReach = (joins: readonly Join[], { standingOf }: Pick<DrawnWithLines, 'standingOf'>): Join[] => joins.filter((join) => isInReach(join, standingOf));

/**
 * Which joins get a line is decided here alone: both ends can be seen at once, at most one column stands between them,
 * and there is a way. Each other one is told by a number at either end.
 */
export function nearJoins(joins: readonly Join[], { standingOf, columnOf, crossings, lines }: DrawnWithLines): Join[] {
  const heightOf = new Map(lines.map(({ join, levels }) => [join, Math.max(...levels) - Math.min(...levels)]));
  return joins.filter((join) => {
    if (!isInReach(join, standingOf) || Math.abs(columnOf.get(join.later)! - columnOf.get(join.earlier)!) > MOST_COLUMNS_APART) return false;
    return crossings.wayOf.get(join)!.kind === 'down' || (heightOf.get(join) ?? Infinity) <= MOST_LINE_PX;
  });
}
