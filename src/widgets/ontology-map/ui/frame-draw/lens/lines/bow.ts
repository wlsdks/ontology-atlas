import type { Point } from "../../../../dial/dial-shapes";
import { curveInto, type ArcPath } from "../../../../flat-graph/marks";
import { arcCrossesBox } from "../../../../flat-graph/names/lit-lines";
import { inside, overlaps, under, type LensDisc } from "../rank-tag";
import { boxAt, curvesCross, gapToCurve, headOf, pointOn, type LineScene } from "./line-scene";
import { visiblePart } from "./number-place";
import {
  BOW_FAULT, BOW_TRIES, CLOSE_BOW_TRIES, CLOSE_ENDS_PX, DISC_GAP_PX, ENDS_APART_PX, LIT_DISC_CLEAR_PX, NUMBERS_APART_PX,
  RISE_MIN_PX, RISE_SHARE,
} from "./line-values";

export type BowSteps = 1 | 2 | 3;

/** Which side of its travel a line bows to, and how many times the usual rise. */
export interface Bow {
  side: "left" | "right";
  steps: BowSteps;
}

/** A line already placed, which the next one keeps clear of. */
export interface LaidLine {
  from: string;
  to: string;
  bow: Bow;
  path: ArcPath;
}

const apart = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/** Writes the line from disc `a` to disc `b` bowed as `bow` says; its top stands the rise above the straight line. O(1). */
export function bowInto(path: ArcPath, a: LensDisc, b: LensDisc, { side, steps }: Bow): void {
  const distance = apart(a, b);
  const rise = Math.max(RISE_MIN_PX, RISE_SHARE * distance) * steps;
  // The y axis points down, so the curve's positive side is right of travel on screen.
  curveInto(path, a, b, ((side === "left" ? -2 : 2) * rise) / distance, a.r + DISC_GAP_PX, b.r + DISC_GAP_PX);
}

/** The middle of what the free map shows of a line, where its number goes first. */
function middleInView(path: ArcPath, { free }: LineScene): Point {
  const { from, to } = visiblePart(path, free) ?? { from: 0, to: 1 };
  return pointOn(path, (from + to) / 2);
}

/** What is wrong with a line at `bow`: the lowest wins. O(names + discs + lines). */
export function bowFaults(path: ArcPath, bow: Bow, from: string, to: string, scene: LineScene, laid: readonly LaidLine[]): number {
  const middle = middleInView(path, scene);
  const number = boxAt(middle, scene.half);
  const clearOfNumber = boxAt(middle, scene.half + NUMBERS_APART_PX);
  const head = headOf(path);
  let cost = (bow.steps - 1) * BOW_FAULT.extraStep + (bow.side === "right" ? BOW_FAULT.rightOfTravel : 0);
  if (overlaps(clearOfNumber, head)) cost += BOW_FAULT.numberOnHead;
  if (!inside(number, scene.free) || under(number, scene.obstacles)) cost += BOW_FAULT.numberOffMap;
  // A title and the census under it share an id and count once.
  const [titlesCrossed, titlesUnder] = [new Set<string>(), new Set<string>()];
  for (const name of scene.names) {
    if (name.isLit && overlaps(head, name.box)) cost += BOW_FAULT.headOnLitName;
    const isTitle = name.isTitle === true && !name.isLit;
    if (isTitle && overlaps(number, name.box)) titlesUnder.add(name.id);
    if (!arcCrossesBox(path, name.box)) continue;
    if (isTitle) titlesCrossed.add(name.id);
    else cost += name.isLit ? BOW_FAULT.crossesLitName : BOW_FAULT.crossesDimName;
  }
  cost += titlesCrossed.size * BOW_FAULT.crossesTitle + titlesUnder.size * BOW_FAULT.numberOnTitle;
  const lit = new Set(scene.litDiscs.map((disc) => disc.id));
  for (const disc of scene.litDiscs) {
    if (disc.id !== from && disc.id !== to && gapToCurve(path, disc, disc.r + LIT_DISC_CLEAR_PX) < disc.r + LIT_DISC_CLEAR_PX) cost += BOW_FAULT.nearLitDisc;
  }
  const domains = scene.domainIds();
  for (const disc of scene.discs()) if (!lit.has(disc.id) && gapToCurve(path, disc, disc.r) < disc.r) cost += domains.has(disc.id) ? BOW_FAULT.crossesDomainDisc : BOW_FAULT.crossesDimDisc;
  for (const other of laid) {
    // An opposite line's left is this one's right, so two sides that differ in name are one curve.
    if (other.from === to && other.to === from && other.bow.side !== bow.side && other.bow.steps === bow.steps) cost += BOW_FAULT.sameAsOpposite;
    const otherNumber = boxAt(middleInView(other.path, scene), scene.half + NUMBERS_APART_PX);
    if (overlaps(clearOfNumber, headOf(other.path)) || overlaps(otherNumber, head)) cost += BOW_FAULT.numberOnHead;
    if (overlaps(clearOfNumber, otherNumber) || arcCrossesBox(other.path, clearOfNumber) || arcCrossesBox(path, otherNumber)) cost += BOW_FAULT.numberOnLine;
    for (const end of [path.a, path.b]) for (const theirs of [other.path.a, other.path.b]) if (apart(end, theirs) < ENDS_APART_PX) {
      cost += end === path.b && theirs === other.path.b ? BOW_FAULT.headsMeet : BOW_FAULT.endsMeet;
    }
    if (arcCrossesBox(path, headOf(other.path)) || arcCrossesBox(other.path, head)) cost += BOW_FAULT.lineOnHead;
    if (curvesCross(path, other.path)) cost += BOW_FAULT.crossesLine;
  }
  return cost;
}

/** Every bow from `a` to `b` with its faults, the fewest first, left before right and low before high at a tie. `path` is written over. */
export function bowsByFault(path: ArcPath, a: LensDisc, b: LensDisc, scene: LineScene, laid: readonly LaidLine[]): { bow: Bow; faults: number }[] {
  return (apart(a, b) < CLOSE_ENDS_PX ? CLOSE_BOW_TRIES : BOW_TRIES).flatMap((steps) => (["left", "right"] as const).map((side) => {
    const bow: Bow = { side, steps };
    bowInto(path, a, b, bow);
    return { bow, faults: bowFaults(path, bow, a.id, b.id, scene, laid) };
  })).sort((one, other) => one.faults - other.faults);
}

/** The bow with the fewest faults. `path` is written over. */
export function chooseBow(path: ArcPath, a: LensDisc, b: LensDisc, scene: LineScene, laid: readonly LaidLine[]): Bow {
  return bowsByFault(path, a, b, scene, laid)[0]!.bow;
}
