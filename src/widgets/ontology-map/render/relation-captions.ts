interface CaptionBox { minX: number; minY: number; maxX: number; maxY: number }
export type CaptionReservation = CaptionBox & { sunk?: boolean };
interface Point { x: number; y: number }
/** A drawn line's quadratic curve, its ends and its control point. */
interface CaptionLine { a: Point; c: Point; b: Point }
/** `x`, `y` is the line's middle. With `line` the caption may slide along it when no place at the middle is clear. */
export interface RelationCaption { edgeId: string; text: string; x: number; y: number; priority: number; normal?: Point; line?: CaptionLine }
export type PlacedRelationCaption = Omit<RelationCaption, 'normal' | 'line'> & CaptionBox;

/** Rows off the line a caption tries at its middle, the line itself first. */
const ROWS_AT_MIDDLE = [0, 1, -1, 2, -2] as const;
/** Rows off the line a slid caption tries: only beside it, so it still reads as that line's. */
const ROWS_ALONG = [0, 1, -1] as const;
/** Where along its line a caption slides, nearest the middle first and clear of the ends' own marks. */
const PLACES_ALONG = [0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8] as const;

function pointOn({ a, c, b }: CaptionLine, t: number): Point {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

export function relationCaptionText(label: string, from: { x: number; y: number }, to: { x: number; y: number }, directional: boolean): string {
  if (!directional) return label;
  const direction = (Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) + 8) % 8;
  return `${['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][direction]} ${label}`;
}

export function captionNormal(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return undefined;
  const sign = dx !== 0 ? Math.sign(dx) : Math.sign(dy);
  return { x: (sign * dy) / length, y: (-sign * dx) / length };
}

export function captionWithinFlatBudget(edge: {
  attended: boolean;
  touchesFocus: boolean;
  spine: boolean;
  folded: boolean;
}): boolean {
  if (edge.attended) return true;
  if (edge.folded) return false;
  return edge.touchesFocus || edge.spine;
}

/**
 * Places captions by priority, at most `limit`, each at the first clear place at its line's middle, else
 * along its `line`, else not at all. O(candidates x (reserved + places x boxes near the line)).
 */
export function placeRelationCaptions(
  candidates: readonly RelationCaption[],
  reserved: readonly CaptionReservation[],
  safe: { left: number; right: number; top: number; bottom: number },
  measure: (text: string) => number,
  height: number,
  limit = 24,
): PlacedRelationCaption[] {
  const placed: PlacedRelationCaption[] = [];
  const overlaps = (left: CaptionBox, right: CaptionBox) => left.minX < right.maxX && left.maxX > right.minX && left.minY < right.maxY && left.maxY > right.minY;
  const boxAt = (x: number, y: number, width: number): CaptionBox => ({ minX: x - width / 2, maxX: x + width / 2, minY: y - height / 2, maxY: y + height / 2 });
  const fits = (box: CaptionBox, marks: readonly CaptionReservation[]) => [box.minX, box.maxX, box.minY, box.maxY].every(Number.isFinite)
    && box.minX >= safe.left && box.maxX <= safe.right && box.minY >= safe.top && box.maxY <= safe.bottom
    && !marks.some((item) => !item.sunk && overlaps(box, item)) && !placed.some((item) => overlaps(box, item));
  const clearPlace = ({ x, y, normal, line }: RelationCaption, width: number): Point | null => {
    const beside = (point: Point, row: number) => ({ x: point.x + row * height * (normal?.x ?? 0), y: point.y + row * height * (normal?.y ?? 0) });
    for (const row of normal ? ROWS_AT_MIDDLE : [0]) {
      const place = beside({ x, y }, row);
      if (fits(boxAt(place.x, place.y, width), reserved)) return place;
    }
    if (!line) return null;
    const { a, c, b } = line;
    const reachX = width / 2 + height;
    const reachY = height * 1.5;
    const around = { minX: Math.min(a.x, c.x, b.x) - reachX, maxX: Math.max(a.x, c.x, b.x) + reachX, minY: Math.min(a.y, c.y, b.y) - reachY, maxY: Math.max(a.y, c.y, b.y) + reachY };
    const near = reserved.filter((item) => overlaps(around, item));
    for (const row of normal ? ROWS_ALONG : [0]) {
      for (const t of PLACES_ALONG) {
        const place = beside(pointOn(line, t), row);
        if (fits(boxAt(place.x, place.y, width), near)) return place;
      }
    }
    return null;
  };
  for (const candidate of candidates.toSorted((a, b) => b.priority - a.priority || (a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0))) {
    if (placed.length >= limit) break;
    const width = measure(candidate.text) + 8;
    const place = clearPlace(candidate, width);
    if (!place) continue;
    const { edgeId, text, priority } = candidate;
    placed.push({ edgeId, text, priority, ...place, ...boxAt(place.x, place.y, width) });
  }
  return placed;
}
