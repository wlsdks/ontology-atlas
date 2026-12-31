import type { Point } from "../../../../dial/dial-shapes";
import { curveInto, type ArcPath } from "../../../../flat-graph/marks";
import { arcCrossesBox } from "../../../../flat-graph/names/lit-lines";
import { inside, overlaps, under, type LensDisc } from "../rank-tag";
import { boxAt, curvesCross, gapToCurve, pointOn, type LineScene } from "./line-scene";
import {
  BOW_FAULT, BOW_TRIES, CLOSE_BOW_TRIES, CLOSE_ENDS_PX, DISC_GAP_PX, ENDS_APART_PX, HEAD_PX, LIT_DISC_CLEAR_PX, NUMBERS_APART_PX,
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

/** What is wrong with a line at `bow`: the lowest wins. O(names + discs + lines). */
export function bowFaults(path: ArcPath, bow: Bow, from: string, to: string, scene: LineScene, laid: readonly LaidLine[]): number {
  const middle = pointOn(path, 0.5);
  const number = boxAt(middle, scene.half);
  const clearOfNumber = boxAt(middle, scene.half + NUMBERS_APART_PX);
  const back = apart(path.b, path.c) || 1;
  const head = boxAt({ x: path.b.x + ((path.c.x - path.b.x) / back) * (HEAD_PX / 2), y: path.b.y + ((path.c.y - path.b.y) / back) * (HEAD_PX / 2) }, HEAD_PX / 2);
  let cost = (bow.steps - 1) * BOW_FAULT.extraStep + (bow.side === "right" ? BOW_FAULT.rightOfTravel : 0);
  if (!inside(number, scene.free) || under(number, scene.obstacles)) cost += BOW_FAULT.numberOffMap;
  for (const name of scene.names) {
    if (name.isLit && overlaps(head, name.box)) cost += BOW_FAULT.headOnLitName;
    if (arcCrossesBox(path, name.box)) cost += name.isLit ? BOW_FAULT.crossesLitName : BOW_FAULT.crossesDimName;
  }
  const lit = new Set(scene.litDiscs.map((disc) => disc.id));
  for (const disc of scene.litDiscs) {
    if (disc.id !== from && disc.id !== to && gapToCurve(path, disc, disc.r + LIT_DISC_CLEAR_PX) < disc.r + LIT_DISC_CLEAR_PX) cost += BOW_FAULT.nearLitDisc;
  }
  for (const disc of scene.discs()) if (!lit.has(disc.id) && gapToCurve(path, disc, disc.r) < disc.r) cost += BOW_FAULT.crossesDimDisc;
  for (const other of laid) {
    // An opposite line's left is this one's right, so two sides that differ in name are one curve.
    if (other.from === to && other.to === from && other.bow.side !== bow.side && other.bow.steps === bow.steps) cost += BOW_FAULT.sameAsOpposite;
    const otherNumber = boxAt(pointOn(other.path, 0.5), scene.half + NUMBERS_APART_PX);
    if (overlaps(clearOfNumber, otherNumber) || arcCrossesBox(other.path, clearOfNumber) || arcCrossesBox(path, otherNumber)) cost += BOW_FAULT.numberOnLine;
    for (const end of [path.a, path.b]) for (const theirs of [other.path.a, other.path.b]) if (apart(end, theirs) < ENDS_APART_PX) cost += BOW_FAULT.endsMeet;
    if (curvesCross(path, other.path)) cost += BOW_FAULT.crossesLine;
  }
  return cost;
}

/** The bow with the fewest faults, left before right and low before high at a tie. `path` is written over. */
export function chooseBow(path: ArcPath, a: LensDisc, b: LensDisc, scene: LineScene, laid: readonly LaidLine[]): Bow {
  let best: Bow = { side: "left", steps: 1 };
  let least = Infinity;
  for (const steps of apart(a, b) < CLOSE_ENDS_PX ? CLOSE_BOW_TRIES : BOW_TRIES) for (const side of ["left", "right"] as const) {
    const bow: Bow = { side, steps };
    bowInto(path, a, b, bow);
    const cost = bowFaults(path, bow, a.id, b.id, scene, laid);
    if (cost < least) [best, least] = [bow, cost];
  }
  return best;
}
