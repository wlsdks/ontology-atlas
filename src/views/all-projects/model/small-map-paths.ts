import type { SmallLine, SmallMap, SmallMark } from '@/shared/contract/projects-folder';

/** A small map as what is drawn of it, so that a project costs a few lines of text and a few elements. */
export interface SmallMapPaths {
  holds: string;
  needs: string;
  discs: string;
  cores: string;
  dots: string;
  hub: string;
  hubCore: string;
}

/** Of a disc's radius. */
const CORE_SHARE = 0.55;

const disc = ({ x, y }: SmallMark, radius: number) => `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0`;
const discs = (marks: readonly SmallMark[], share: number) => marks.map((mark) => disc(mark, Math.round(mark.radius * share))).join('');
const lines = (all: readonly SmallLine[]) => all.map(({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`).join('');

/** `null` for a map that holds nothing to draw. O(marks + lines), which Atlas bounds. */
export function smallMapPaths(small: SmallMap): SmallMapPaths | null {
  const hub = small.project ? [small.project] : [];
  if (hub.length + small.domains.length === 0) return null;
  return {
    holds: lines(small.holds),
    needs: lines(small.needs),
    discs: discs(small.domains, 1),
    cores: discs(small.domains, CORE_SHARE),
    dots: discs(small.capabilities, 1),
    hub: discs(hub, 1),
    hubCore: discs(hub, CORE_SHARE),
  };
}
