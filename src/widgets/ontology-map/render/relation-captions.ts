import { bboxesOverlap, BoxGrid, type LabelBBox } from './label-layout';

export type CaptionReservation = LabelBBox & { sunk?: boolean };
interface Point { x: number; y: number }
/** A drawn line's quadratic curve, its ends and its control point. */
interface CaptionLine { a: Point; c: Point; b: Point }
/** Where a caption stands: how far along its line, 0.5 its middle, and how many rows beside it. */
export interface CaptionSeat { along: number; row: number }
/**
 * `x`, `y` is the line's middle. A caption that `slides` may stand along `line` when no place at the
 * middle is clear, and `held` is the seat it took the frame before.
 */
export interface RelationCaption { edgeId: string; text: string; x: number; y: number; priority: number; normal?: Point; line?: CaptionLine; slides?: boolean; held?: CaptionSeat }
/** A caption that is `leaving` lost its seat this frame and goes from where it stands. */
export interface PlacedRelationCaption extends LabelBBox { edgeId: string; text: string; x: number; y: number; priority: number; seat: CaptionSeat; leaving: boolean }
/** A caption as drawn, whole unless `ink` says less. */
export type DrawnRelationCaption = PlacedRelationCaption & { ink?: number };

const MIDDLE = 0.5;
/** The seats at a line's middle: the line itself first, then the rows beside it. */
const SEATS_AT_MIDDLE: readonly CaptionSeat[] = [0, 1, -1, 2, -2].map((row) => ({ along: MIDDLE, row }));
/** The seats along a line, nearest the middle first and clear of the ends' own marks: on it, then one row beside it, so it still reads as that line's. */
const SEATS_ALONG: readonly CaptionSeat[] = [0, 1, -1].flatMap((row) => [0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8].map((along) => ({ along, row })));
/** The most captions one frame draws. */
const CAPTIONS_PER_FRAME = 24;
/** The most captions that look for a seat along their line in one frame, so a hub's lines never cost a whole frame. */
export const SLIDES_PER_FRAME = 24;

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
 * Places captions by priority, at most `CAPTIONS_PER_FRAME`. Each keeps its `held` seat while that is
 * clear; where it is not, the caption is `leaving`, or looks again at once when nothing `fades`. The rest
 * take a seat at their line's middle, and only then do `SLIDES_PER_FRAME` of those left look along their
 * line, so none slides into another's middle. O(marks + candidates x marks near a caption).
 */
export function placeRelationCaptions(
  candidates: readonly RelationCaption[],
  reserved: readonly CaptionReservation[],
  safe: { left: number; right: number; top: number; bottom: number },
  measure: (text: string) => number,
  height: number,
  { fades = true }: { fades?: boolean } = {},
): PlacedRelationCaption[] {
  const placed: PlacedRelationCaption[] = [];
  const inSafe = { minX: safe.left, minY: safe.top, maxX: safe.right, maxY: safe.bottom };
  const marks = new BoxGrid<LabelBBox>(inSafe);
  for (const mark of reserved) if (!mark.sunk && bboxesOverlap(mark, inSafe)) marks.insert(mark, mark);
  const clear = (box: LabelBBox) => box.minX >= safe.left && box.maxX <= safe.right && box.minY >= safe.top && box.maxY <= safe.bottom
    && !placed.some((item) => bboxesOverlap(box, item)) && !marks.some(box, (mark) => bboxesOverlap(box, mark));
  const widthOf = (caption: RelationCaption) => measure(caption.text) + 8;
  // One box for every seat tried: a hub tries thousands in a frame.
  const tried = { x: 0, y: 0, minX: 0, maxX: 0, minY: 0, maxY: 0 };
  const tryAt = (caption: RelationCaption, { along, row }: CaptionSeat, width: number): void => {
    const on = along === MIDDLE || !caption.line ? caption : pointOn(caption.line, along);
    tried.x = on.x + row * height * (caption.normal?.x ?? 0);
    tried.y = on.y + row * height * (caption.normal?.y ?? 0);
    tried.minX = tried.x - width / 2;
    tried.maxX = tried.x + width / 2;
    tried.minY = tried.y - height / 2;
    tried.maxY = tried.y + height / 2;
  };
  const standing = ({ edgeId, text, priority }: RelationCaption, seat: CaptionSeat, leaves = false): PlacedRelationCaption => ({ edgeId, text, priority, ...tried, seat, leaving: leaves });
  const takeFirstClear = (caption: RelationCaption, seats: readonly CaptionSeat[]): boolean => {
    const width = widthOf(caption);
    for (const seat of seats) {
      if (seat.row !== 0 && !caption.normal) continue;
      tryAt(caption, seat, width);
      if (!clear(tried)) continue;
      placed.push(standing(caption, seat));
      return true;
    }
    return false;
  };

  const leaving: PlacedRelationCaption[] = [];
  const seatless: RelationCaption[] = [];
  for (const caption of candidates.toSorted((a, b) => b.priority - a.priority || (a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0))) {
    if (!caption.held) {
      seatless.push(caption);
      continue;
    }
    tryAt(caption, caption.held, widthOf(caption));
    if ((caption.slides || caption.held.along === MIDDLE) && clear(tried)) placed.push(standing(caption, caption.held));
    else if (fades) leaving.push(standing(caption, caption.held, true));
    else seatless.push(caption);
  }
  placed.unshift(...leaving);
  const sliding: RelationCaption[] = [];
  for (const caption of seatless) {
    if (placed.length >= CAPTIONS_PER_FRAME) return placed;
    if (!takeFirstClear(caption, SEATS_AT_MIDDLE) && caption.slides && sliding.length < SLIDES_PER_FRAME) sliding.push(caption);
  }
  for (const caption of sliding) {
    if (placed.length >= CAPTIONS_PER_FRAME) break;
    takeFirstClear(caption, SEATS_ALONG);
  }
  return placed;
}
