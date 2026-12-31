import type { Box, NameSide, Point } from "../../../../dial/dial-shapes";
import type { ArcPath } from "../../../../flat-graph/marks";
import { arcCrossesBox, segmentCrossesBox } from "../../../../flat-graph/names/lit-lines";
import { inside, overlaps, touches, under } from "../rank-tag";
import { headOf, type LineScene } from "./line-scene";
import { SEAT_FAULT, SEAT_FAULT_TO_LEAVE, START_KEPT_PX } from "./line-values";

/** The name of a line's end, which may stand on several sides of its disc. */
export interface EndName {
  /** The concept it names. */
  id: string;
  /** Its disc's centre. */
  at: Point;
  width: number;
  height: number;
  /** From the disc's centre to its nearest edge, the same on every side. */
  reach: number;
  /** The side the map drew it on. */
  drawn: NameSide;
  /** The sides it may take, the first before the others. */
  sides: readonly NameSide[];
  /** A domain's title with the census under it, which it carries only below its disc. */
  withCensus?: { width: number; height: number };
}

export type NameSides = ReadonlyMap<string, NameSide>;

export function seatBox(end: EndName, side: NameSide): Box {
  const { at: { x, y }, reach } = end;
  const { width, height } = side === "below" ? end.withCensus ?? end : end;
  if (side === "right") return { minX: x + reach, maxX: x + reach + width, minY: y - height / 2, maxY: y + height / 2 };
  if (side === "left") return { minX: x - reach - width, maxX: x - reach, minY: y - height / 2, maxY: y + height / 2 };
  const top = side === "below" ? y + reach : y - reach - height;
  return { minX: x - width / 2, maxX: x + width / 2, minY: top, maxY: top + height };
}

/** The piece of a line its reader starts from. */
function startCrosses({ a, c }: ArcPath, box: Box): boolean {
  const length = Math.hypot(c.x - a.x, c.y - a.y) || 1;
  return segmentCrossesBox(a.x, a.y, a.x + ((c.x - a.x) / length) * START_KEPT_PX, a.y + ((c.y - a.y) / length) * START_KEPT_PX, box);
}

/** What no line changes about each side of each end's name. O(ends × (discs + names)). */
export function groundFaults(ends: readonly EndName[], scene: LineScene): ReadonlyMap<string, readonly number[]> {
  const lit = new Set(scene.litDiscs.map(({ id }) => id));
  const kept = scene.names.filter((name) => (name.isLit || name.isTitle === true) && !ends.some(({ id }) => id === name.id));
  return new Map(ends.map((end) => [end.id, end.sides.map((side) => {
    const box = seatBox(end, side);
    let faults = side === end.drawn ? 0 : SEAT_FAULT.leavesSide;
    if (!inside(box, scene.free) || under(box, scene.obstacles)) faults += SEAT_FAULT.offMap;
    for (const disc of scene.discs()) if (disc.id !== end.id && touches(box, disc)) faults += lit.has(disc.id) ? SEAT_FAULT.onLitDisc : SEAT_FAULT.onDimDisc;
    for (const name of kept) if (overlaps(box, name.box)) faults += SEAT_FAULT.onKeptName;
    return faults;
  })] as const));
}

/**
 * The side each end's name takes among `paths`: off every arrowhead, the start of every line, the
 * other kept names and the lit discs. A name holds its side while that breaks no such rule; the rest
 * choose, the one with the fewest free sides first. O(ends² × sides + ends × sides × lines).
 */
export function seatNames(ends: readonly EndName[], ground: ReadonlyMap<string, readonly number[]>, paths: readonly ArcPath[], held: NameSides): NameSides {
  const heads = paths.map(headOf);
  const waiting = new Map(ends.map((end) => [end.id, end.sides.map((side, k) => {
    const box = seatBox(end, side);
    let faults = ground.get(end.id)![k]!;
    for (const head of heads) if (overlaps(box, head)) faults += SEAT_FAULT.coversHead;
    for (const path of paths) if (startCrosses(path, box)) faults += SEAT_FAULT.coversStart;
      else if (arcCrossesBox(path, box)) faults += SEAT_FAULT.crossesLine;
    return { side, box, faults };
  })] as const));
  const taken = new Map<string, NameSide>();
  const seat = (id: string, { side, box }: { side: NameSide; box: Box }) => {
    taken.set(id, side);
    waiting.delete(id);
    for (const seats of waiting.values()) for (const other of seats) if (overlaps(other.box, box)) other.faults += SEAT_FAULT.onKeptName;
  };
  for (const [id, seats] of [...waiting]) {
    const now = seats.find(({ side }) => side === held.get(id));
    if (now && now.faults < SEAT_FAULT_TO_LEAVE) seat(id, now);
  }
  const freeSides = (seats: readonly { faults: number }[]) => seats.filter(({ faults }) => faults < SEAT_FAULT_TO_LEAVE).length;
  while (waiting.size > 0) {
    const [id, seats] = [...waiting].reduce((a, b) => (freeSides(b[1]) < freeSides(a[1]) ? b : a));
    seat(id, seats.reduce((a, b) => (b.faults < a.faults ? b : a)));
  }
  return taken;
}
