import type { Box, Point } from "../../../../dial/dial-shapes";
import { along, MS } from "../../../../flat-graph/agent/tween";
import type { ArcPath } from "../../../../flat-graph/marks";
import { overlaps, type LensDisc } from "../rank-tag";
import { bowInto, chooseBow, type LaidLine } from "./bow";
import { lineState, stepLook, strongestLook, type DrawnLook } from "./line-look";
import { boxAt, pointsOn, type LineScene } from "./line-scene";
import { lineKey, standOn, type HeldLine, type LensLineSet, type MapLensLine } from "./line-set";
import { NUMBER_PRESS_PX, ROW_GAP_PX, SHORT_LINE_PX } from "./line-values";
import { numberBesideDisc, numberOnDisc, numberOnLine } from "./number-place";
import { placeStub, type Stub } from "./stub-place";

/** A line from disc to disc as one frame draws it. */
export interface DrawnCurve {
  line: MapLensLine;
  key: string;
  path: ArcPath;
  look: DrawnLook;
  alpha: number;
  isWeak: boolean;
}

/** The dashes the lines to folders share; the weaker line's own end in an arrowhead. */
export interface DrawnStub {
  stub: Stub;
  look: DrawnLook;
  alpha: number;
  isWeak: boolean;
}

export interface DrawnNumber {
  line: MapLensLine;
  key: string;
  figure: number;
  box: Box;
  /** Where a press means this line. */
  press: Box;
  look: DrawnLook;
  alpha: number;
}

/** A frame's lines in the order they paint: the weakest first and the chosen one last. */
export interface LensLinePlan {
  set: LensLineSet;
  curves: DrawnCurve[];
  stubs: DrawnStub[];
  numbers: DrawnNumber[];
  /** What the next frame's dim names give way to. */
  yieldBoxes: Box[];
}

export interface LinePlanInput {
  set: LensLineSet;
  scene: LineScene;
  /** By the end's id, where it stands: on its own disc, or on the one it is folded into. */
  stands: ReadonlyMap<string, LensDisc>;
  /** Whether the camera has landed, so that a new line can choose its place. */
  isSettled: boolean;
  /** Whether the camera moves, so that a number crowded onto its disc looks for a place again. */
  isMoving: boolean;
  ramp: number;
  /** The concept under the pointer. */
  pointed: string | null;
  restInk: number;
  nameGapPx: number;
  now: number;
  reducedMotion: boolean;
}

interface Placed {
  line: MapLensLine;
  key: string;
  held: HeldLine;
  from: LensDisc;
  to: LensDisc | null;
  look: DrawnLook;
  alpha: number;
}

const HEAD_YIELD_PX = 7;
const LINE_YIELD_PX = 3;
const LINE_YIELD_PIECES = 8;
const STUB_YIELD_PIECES = 3;

const isOneDisc = ({ from, to }: Placed): boolean => to !== null && (to.id === from.id || (to.x === from.x && to.y === from.y));
const isWeak = ({ line }: Placed): boolean => line.number === null;

/**
 * Plans the lens's lines over this frame's marks. A line chooses its bow, and its number or stub a
 * place, once the camera has landed; both stand from then on, and only a place that comes to cover a
 * lit name, a lit disc, another number or the map's edge is chosen again. O(lines × (names + marks)).
 */
export function planLines(input: LinePlanInput): LensLinePlan {
  const { set } = input;
  const placed = set.lines.flatMap((line) => placedLine(line, input) ?? []);
  const curved = placed.filter((entry) => entry.to !== null && !isOneDisc(entry));
  layCurves(curved, input.scene);
  const plan = new PlanInProgress(input, curved.map(({ held }) => held.path));
  const stubbed = new Set<string>();
  for (const entry of placed) {
    if (entry.to !== null) {
      if (isOneDisc(entry)) plan.addOnDisc(entry);
      else plan.addCurve(entry);
    } else if (isWeak(entry)) plan.addWeakStub(entry);
    else if (!stubbed.has(entry.from.id)) {
      stubbed.add(entry.from.id);
      plan.addSharedStub(placed.filter((mate) => mate.to === null && !isWeak(mate) && mate.from.id === entry.from.id));
    }
  }
  standOn(set, new Set(placed.flatMap(({ from, to }) => (to === null ? [from.id] : [from.id, to.id]))));
  const { curves, stubs, numbers } = plan;
  const paintOrder = (a: DrawnCurve | DrawnNumber, b: DrawnCurve | DrawnNumber) =>
    Number(a.key === set.chosen) - Number(b.key === set.chosen) || (b.line.number ?? Infinity) - (a.line.number ?? Infinity) || 0;
  return { set, curves: curves.sort(paintOrder), stubs, numbers: numbers.sort(paintOrder), yieldBoxes: yieldBoxesOf(plan) };
}

/** The line where its ends stand, or null while an end has no place on this map or the camera has yet to land. */
function placedLine(line: MapLensLine, { set, stands, isSettled, ramp, pointed, restInk, now, reducedMotion }: LinePlanInput): Placed | null {
  const key = lineKey(line);
  const held = set.held.get(key)!;
  const from = stands.get(line.from);
  const to = line.to === null ? null : stands.get(line.to);
  if (!from || to === undefined) return null;
  if (held.bornAt === null) {
    if (!isSettled) return null;
    held.bornAt = now;
  }
  const state = lineState({ key, stands: to === null ? [from.id] : [from.id, to.id], chosen: set.chosen, pointed, underPointer: set.underPointer });
  return {
    line, key, held, from, to,
    look: stepLook(held.look, state, { isWeak: line.number === null, restInk, now, reducedMotion }),
    alpha: reducedMotion ? ramp : Math.min(ramp, along(now, held.bornAt, MS.settle)),
  };
}

/** Bows every line: those that hold their bow first, so a line that has just come keeps clear of them. */
function layCurves(curved: readonly Placed[], scene: LineScene): void {
  const laid: LaidLine[] = [];
  const lay = ({ from, to, held }: Placed) => laid.push({ from: from.id, to: to!.id, bow: held.bow!, path: held.path });
  for (const entry of curved) if (entry.held.bow) {
    bowInto(entry.held.path, entry.from, entry.to!, entry.held.bow);
    lay(entry);
  }
  for (const entry of curved) if (!entry.held.bow) {
    entry.held.bow = chooseBow(entry.held.path, entry.from, entry.to!, scene, laid);
    bowInto(entry.held.path, entry.from, entry.to!, entry.held.bow);
    lay(entry);
  }
}

/** The numbers and stubs taking their places in the list's order, each clear of those before it. */
class PlanInProgress implements Pick<LensLinePlan, "curves" | "stubs" | "numbers"> {
  readonly curves: DrawnCurve[] = [];
  readonly stubs: DrawnStub[] = [];
  readonly numbers: DrawnNumber[] = [];
  readonly #taken: Box[] = [];
  readonly #input: LinePlanInput;
  readonly #paths: readonly ArcPath[];

  constructor(input: LinePlanInput, paths: readonly ArcPath[]) {
    this.#input = input;
    this.#paths = paths;
  }

  addCurve(entry: Placed): void {
    const { scene } = this.#input;
    const { line, key, held, look, alpha } = entry;
    this.curves.push({ line, key, path: held.path, look, alpha, isWeak: isWeak(entry) });
    if (isWeak(entry)) return;
    const found = this.#staysAtDisc(held.number) ? null : numberOnLine(held.path, held.number, scene, this.#taken, this.#paths.filter((path) => path !== held.path));
    held.number = found?.place ?? { at: "disc" };
    if (found) this.#number(entry, found.box, pressRound(found.box));
    else this.#numberBeside(entry);
  }

  addOnDisc(entry: Placed): void {
    const { scene, nameGapPx } = this.#input;
    if (isWeak(entry)) return;
    const box = numberOnDisc(entry.from, scene, this.#taken, nameGapPx);
    if (box) this.#number(entry, box, pressByDisc(box, entry.from));
  }

  addSharedStub(mates: readonly Placed[]): void {
    const { scene } = this.#input;
    const stub = this.#placedStub(mates[0]!.from.id, mates[0]!.from, mates.length);
    if (!stub) {
      for (const mate of mates) this.#numberBeside(mate);
      return;
    }
    this.stubs.push({ stub, look: strongestLook(mates.map(({ look }) => look)), alpha: Math.max(...mates.map(({ alpha }) => alpha)), isWeak: false });
    mates.forEach((mate, k) => {
      const box = stub.row[k]!;
      this.#number(mate, box, mates.length === 1 ? pressRound(box) : pressInRow(box, scene.half));
    });
  }

  addWeakStub({ key, from, look, alpha }: Placed): void {
    const stub = this.#placedStub(key, from, 0);
    if (stub) this.stubs.push({ stub, look, alpha, isWeak: true });
  }

  #placedStub(key: string, disc: LensDisc, count: number): Stub | null {
    const { set, scene } = this.#input;
    const held = set.stubs.get(key) ?? null;
    const found = this.#staysAtDisc(held) ? null : placeStub(disc, count, held, scene, this.#taken, this.#paths);
    set.stubs.set(key, found?.place ?? { at: "disc" });
    return found?.stub ?? null;
  }

  /** A number that found no place looks again only while the camera moves, so it never hops on a map at rest. */
  #staysAtDisc(place: { at: string } | null): boolean {
    return place?.at === "disc" && !this.#input.isMoving;
  }

  #numberBeside(entry: Placed): void {
    const { scene, nameGapPx } = this.#input;
    const box = numberBesideDisc(entry.from, scene, this.#taken, nameGapPx);
    if (box) this.#number(entry, box, pressByDisc(box, entry.from));
  }

  #number({ line, key, look, alpha }: Placed, box: Box, press: Box): void {
    this.#taken.push(box);
    this.numbers.push({ line, key, figure: line.number!, box, press, look, alpha });
  }
}

const centreOf = (box: Box): Point => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
const pressRound = (box: Box): Box => boxAt(centreOf(box), NUMBER_PRESS_PX / 2);

/** A number in a row answers over its own pitch, so two never share a press. */
function pressInRow(box: Box, half: number): Box {
  const { minY, maxY } = pressRound(box);
  const { x } = centreOf(box);
  const wide = half + ROW_GAP_PX / 2;
  return { minX: x - wide, maxX: x + wide, minY, maxY };
}

/** A number on a disc answers only on itself, so the rest of the disc still selects its concept. */
function pressByDisc(box: Box, disc: LensDisc): Box {
  const wide = pressRound(box);
  return overlaps(wide, boxAt(disc, disc.r)) ? box : wide;
}

function yieldBoxesOf({ curves, stubs, numbers }: Pick<LensLinePlan, "curves" | "stubs" | "numbers">): Box[] {
  const boxes = numbers.map(({ box }) => box);
  for (const { path } of curves) {
    boxes.push(boxAt(path.b, HEAD_YIELD_PX));
    const points = pointsOn(path, LINE_YIELD_PIECES);
    const length = points.reduce((sum, p, k) => (k === 0 ? 0 : sum + Math.hypot(p.x - points[k - 1]!.x, p.y - points[k - 1]!.y)), 0);
    if (length < SHORT_LINE_PX) for (const point of points) boxes.push(boxAt(point, LINE_YIELD_PX));
  }
  for (const { stub: { from, to }, isWeak: endsInHead } of stubs) {
    if (endsInHead) boxes.push(boxAt(to, HEAD_YIELD_PX));
    for (let k = 0; k <= STUB_YIELD_PIECES; k += 1) {
      const share = k / STUB_YIELD_PIECES;
      boxes.push(boxAt({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }, LINE_YIELD_PX));
    }
  }
  return boxes;
}
