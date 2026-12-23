export interface TitleBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TitleCandidate {
  id: string;
  /** Where the title would stand, above its own cluster. */
  box: TitleBox;
  /** The name's box alone, without its count line, for where the whole title does not fit. */
  nameOnly?: TitleBox;
  disc: { x: number; y: number; r: number };
  /** Larger is farther from the reader. */
  depth: number;
}

const boxesMeet = (a: TitleBox, b: TitleBox) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

function boxMeetsDisc(box: TitleBox, disc: { x: number; y: number; r: number }): boolean {
  const nx = Math.min(Math.max(disc.x, box.minX), box.maxX);
  const ny = Math.min(Math.max(disc.y, box.minY), box.maxY);
  return Math.hypot(disc.x - nx, disc.y - ny) < disc.r;
}

/** How far the title was moved sideways from its cluster's centre to stay inside the free map. */
const shiftOf = (box: TitleBox, disc: { x: number }) => Math.abs((box.minX + box.maxX) / 2 - disc.x);
/** A shift this small, px, is rounding, not a move. */
const UNMOVED_PX = 1;

/**
 * The domain titles that stand, and whether each keeps its count line. A title whose centre was
 * moved past its own cluster never stands, since it would name whatever it landed on; those over
 * their own centre choose first, then nearest first. One gives way when it would sit on another
 * cluster's disc, on a title already standing or on a fixed label such as the project's, first by
 * dropping its count line. A name outranks a count line, so where only another title's count line is
 * in the way, that line goes. O(k² + k·f).
 */
export function standingDomainTitles(candidates: readonly TitleCandidate[], fixedLabels: readonly TitleBox[] = []): Map<string, "whole" | "name"> {
  const moved = (c: TitleCandidate) => (shiftOf(c.nameOnly ?? c.box, c.disc) > UNMOVED_PX ? 1 : 0);
  const order = candidates.toSorted((a, b) => moved(a) - moved(b) || a.depth - b.depth);
  const taken = new Map<TitleCandidate, TitleBox>();
  const standing = new Map<string, "whole" | "name">();
  const stand = (c: TitleCandidate, box: TitleBox) => {
    taken.set(c, box);
    standing.set(c.id, box === c.box ? "whole" : "name");
  };
  for (const c of order) {
    const offClusters = (box: TitleBox) => shiftOf(box, c.disc) <= c.disc.r
      && !fixedLabels.some((label) => boxesMeet(label, box))
      && !candidates.some((o) => o.id !== c.id && boxMeetsDisc(box, o.disc));
    const metBy = (box: TitleBox) => [...taken].filter(([, other]) => boxesMeet(other, box)).map(([other]) => other);
    const box = [c.box, c.nameOnly].find((b) => b !== undefined && offClusters(b) && metBy(b).length === 0);
    if (box) {
      stand(c, box);
      continue;
    }
    const name = c.nameOnly ?? c.box;
    const inWay = offClusters(name) ? metBy(name) : [];
    if (inWay.length === 0 || !inWay.every((other) => other.nameOnly !== undefined && !boxesMeet(other.nameOnly, name))) continue;
    for (const other of inWay) stand(other, other.nameOnly!);
    stand(c, name);
  }
  return standing;
}
