import type { Box, Point } from "@/widgets/ontology-map/dial/dial-shapes";
import { lastDomainDiscs, lastDrawnDiscs, lastDrawnDots, lastProjectDiscs } from "@/widgets/ontology-map/flat-graph/frame";
import type { DrawnCurve } from "@/widgets/ontology-map/ui/frame-draw/lens/lines/plan-lines";
import type { Seen } from "./lens-lines-on-flat";

/** What a reader must be able to see of the lens's lines, read off a painted frame and not off the rules that place them. */

const HEAD_STEPS = 6;
const NUMBER_EDGE_PX = 1.5;
const CLEAR_PX = 6;

/** Points over the arrowhead, its rim included. */
function headPoints({ path: { b, angle }, look: { headLength, headHalf } }: DrawnCurve): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= HEAD_STEPS; i += 1) for (let j = -i; j <= i; j += 1) {
    const back = (headLength * i) / HEAD_STEPS;
    const aside = (headHalf * j) / HEAD_STEPS;
    points.push({ x: b.x - Math.cos(angle) * back - Math.sin(angle) * aside, y: b.y - Math.sin(angle) * back + Math.cos(angle) * aside });
  }
  return points;
}

const holds = (box: Box, { x, y }: Point, by = 0) => x > box.minX - by && x < box.maxX + by && y > box.minY - by && y < box.maxY + by;

function isOnHead({ path: { b, angle }, look: { headLength, headHalf } }: DrawnCurve, { x, y }: Point): boolean {
  const back = (b.x - x) * Math.cos(angle) + (b.y - y) * Math.sin(angle);
  const aside = Math.abs((y - b.y) * Math.cos(angle) - (x - b.x) * Math.sin(angle));
  return back > 0 && back < headLength && aside < (headHalf * back) / headLength;
}

/** What covers any of an arrowhead in view: a name, a number or another arrowhead, each with whose it is. */
export function coveredHeads({ plan, names }: Seen, free: Box): string[] {
  const faults: string[] = [];
  for (const curve of plan.curves) {
    const points = headPoints(curve).filter((point) => holds(free, point));
    for (const { text, box } of names) if (points.some((point) => holds(box, point))) faults.push(`${curve.key}: name ${text}`);
    for (const { figure, box } of plan.numbers) if (points.some((point) => holds(box, point, NUMBER_EDGE_PX))) faults.push(`${curve.key}: number ${figure}`);
    for (const other of plan.curves) if (other !== curve && points.some((point) => isOnHead(other, point))) faults.push(`${curve.key}: arrowhead ${other.key}`);
  }
  return faults;
}

const gapToBox = (box: Box, { x, y }: Point) => Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minY - y, 0, y - box.maxY));

/** Every drawn disc and dot a stub's dashes or numbers come within six px of, the disc it leaves aside. */
export function crowdedStubs({ plan }: Seen): string[] {
  const marks = [...lastDrawnDiscs(), ...lastDomainDiscs(), ...lastProjectDiscs(), ...lastDrawnDots()];
  return plan.stubs.flatMap(({ stub: { from, to, row } }) => {
    const pieces = Array.from({ length: 21 }, (_, k) => ({ x: from.x + ((to.x - from.x) * k) / 20, y: from.y + ((to.y - from.y) * k) / 20 }));
    return marks.filter((mark) => {
      const gap = Math.min(...pieces.map((p) => Math.hypot(p.x - mark.x, p.y - mark.y)), ...row.map((box) => gapToBox(box, mark))) - mark.r;
      const isOwn = Math.hypot(from.x - mark.x, from.y - mark.y) < mark.r + 4.5;
      return !isOwn && gap < CLEAR_PX - 0.05;
    }).map(({ id }) => id);
  });
}

/** Lines with a number whose number the frame does not show. */
export function linesWithoutNumber({ plan }: Seen): string[] {
  return plan.curves.filter(({ line, key }) => line.number !== null && !plan.numbers.some((number) => number.key === key)).map(({ key }) => key);
}

/** Names and numbers by where they stand, to hold one frame against another. */
export function places({ plan, names }: Seen): Map<string, Point> {
  return new Map([
    ...names.map(({ id, text, box }) => [`${id} ${text}`, { x: box.minX, y: box.minY }] as const),
    ...plan.numbers.map(({ figure, box }) => [`number ${figure}`, { x: box.minX, y: box.minY }] as const),
  ]);
}

/** What both frames show and one of them shows elsewhere. */
export function moved(before: Seen, after: Seen): string[] {
  const then = places(before);
  return [...places(after)].filter(([key, { x, y }]) => then.has(key) && Math.hypot(then.get(key)!.x - x, then.get(key)!.y - y) > 0.5).map(([key]) => key);
}
