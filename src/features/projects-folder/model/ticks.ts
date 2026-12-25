import type { Project } from '@/shared/contract/projects-folder';

/** What stands ticked: what the person did to a row, and for any other what the look ticked by itself. */
export interface Ticks {
  byHand: ReadonlyMap<string, boolean>;
  /** The rows the look had ticked as the person began to choose while it went on: it ticks no more. `null` before. */
  bySight: ReadonlySet<string> | null;
}

export const NO_TICKS: Ticks = { byHand: new Map(), bySight: null };

/** One whose files are only in the cloud is not opened until they are here. */
export const isTicked = ({ byHand, bySight }: Ticks, { path, isHere, isTicked: isBySight }: Project): boolean =>
  isHere && (byHand.get(path) ?? (bySight === null ? isBySight : bySight.has(path)));

/** `shown` are the rows of a look that goes on, and `null` once it is over. */
export function tick({ byHand, bySight }: Ticks, paths: readonly string[], isOn: boolean, shown: readonly Project[] | null): Ticks {
  const next = new Map(byHand);
  for (const path of paths) next.set(path, isOn);
  return {
    byHand: next,
    bySight: bySight ?? (shown === null ? null : new Set(shown.filter((project) => project.isTicked).map(({ path }) => path))),
  };
}
