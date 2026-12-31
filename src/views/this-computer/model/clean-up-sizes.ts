import type { CleanUpRow, CleanUpRows, HeldParts } from './clean-up-rows';

/** Under it a list box folds, as `computer-columns` does. */
const FULL_LIST = 860;
/** Under it the lane of a row begins right after its name, as `ListRow` says. */
const NARROW_LIST = 660;
/** What stands beside the lane in a row of `computer-columns`, both ends included. */
const BESIDE_LANE = { full: 576, folded: 426, narrow: 260 };
/** After the longest bar stands its amount. */
const AMOUNT = 74;
const LEAST_PART = 2;

export interface ListSizes {
  isFolded: boolean;
  laneWidth: number;
}

export function listSizesOf(listWidth: number): ListSizes {
  const isFolded = listWidth < FULL_LIST;
  return { isFolded, laneWidth: Math.max(0, listWidth - BESIDE_LANE[listWidth < NARROW_LIST ? 'narrow' : isFolded ? 'folded' : 'full']) };
}

export const heldOf = ({ cacheBytes, stayingCacheBytes, nodeModulesBytes, restBytes }: HeldParts): number => cacheBytes + stayingCacheBytes + nodeModulesBytes + restBytes;

/** Pixels a byte, on which the largest of all rows is as long as its lane allows. */
export function barScaleOf({ merged, cache, kept, others }: CleanUpRows, laneWidth: number): number {
  const largest = Math.max(0, ...[...merged, ...cache, ...kept, ...others].map(({ parts }) => (parts ? heldOf(parts) : 0)));
  return largest > 0 ? Math.max(0, laneWidth - AMOUNT) / largest : 0;
}

const HALF_LANE_BYTES = 64_000_000_000;

/**
 * Pixels a byte for a row that is still counted. The largest row is not known yet, so each bar only nears the end of
 * its lane: it gets longer with every byte, however many come, and no other bar changes with it.
 */
export function countingScaleOf({ parts }: Pick<CleanUpRow, 'parts'>, laneWidth: number): number {
  return Math.max(0, laneWidth - AMOUNT) / (HALF_LANE_BYTES + (parts ? heldOf(parts) : 0));
}

export type PartName = 'cache' | 'stayingCache' | 'nodeModules' | 'rest';

/** The parts that a row draws, each with its width in px; one alone where the row `goesWhole`. */
export function drawnParts({ parts }: Pick<CleanUpRow, 'parts'>, scale: number, goesWhole: boolean): { name: PartName; width: number }[] {
  if (parts === null) return [];
  if (goesWhole) return heldOf(parts) > 0 ? [{ name: 'cache', width: Math.max(LEAST_PART, heldOf(parts) * scale) }] : [];
  const all = [['cache', parts.cacheBytes], ['stayingCache', parts.stayingCacheBytes], ['nodeModules', parts.nodeModulesBytes], ['rest', parts.restBytes]] as const;
  return all.flatMap(([name, bytes]) => (bytes > 0 ? [{ name, width: Math.max(LEAST_PART, bytes * scale) }] : []));
}
