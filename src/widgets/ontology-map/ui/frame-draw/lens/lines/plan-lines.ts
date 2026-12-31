import type { Box, Point } from "../../../../dial/dial-shapes";
import { along, MS } from "../../../../flat-graph/agent/tween";
import type { ArcPath } from "../../../../flat-graph/marks";
import { overlaps, type LensDisc } from "../rank-tag";
import { arrangeLines, namesSeated } from "./arrange-lines";
import { bowInto } from "./bow";
import { lineState, stepLook, strongestLook, type DrawnLook } from "./line-look";
import { boxAt, crossingsOf, grown, headBox, headOf, pointsOn, type LineScene, type Placed } from "./line-scene";
import { lineKey, standOn, type HeldLine, type LensLineSet, type MapLensLine } from "./line-set";
import { CROSSING_KEPT_HALF_PX, DISC_GAP_PX, NUMBER_PRESS_PX, ROW_GAP_PX, SHORT_LINE_PX } from "./line-values";
import type { EndName, NameSides } from "./name-seats";
import { numberBesideDisc, numberOnDisc, numberOnLine, visiblePart } from "./number-place";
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

/** Where an end stands: its disc as drawn, its ring round it, and as it rests. */
export interface EndStand extends LensDisc {
  restR: number;
}

export interface LinePlanInput {
  set: LensLineSet;
  /** Every name but those in `ends`. */
  scene: LineScene;
  /** The names that may stand on any side of their disc. */
  ends?: readonly EndName[];
  /** By the end's id, where it stands: on its own disc, or on the one it is folded into. */
  stands: ReadonlyMap<string, EndStand>;
  /** Whether the camera has landed, or been waited for long enough, so that a new line can choose its place. */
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

interface PlacedLine {
  line: MapLensLine;
  key: string;
  held: HeldLine;
  from: EndStand;
  to: EndStand | null;
  look: DrawnLook;
  alpha: number;
}

/** The pad of ground a name keeps round its words. */
const HEAD_YIELD_PX = 3;
const LINE_YIELD_PX = 3;
const LINE_YIELD_PIECES = 8;
const STUB_YIELD_PIECES = 3;

const isOneDisc = ({ from, to }: PlacedLine): boolean => to !== null && (to.id === from.id || (to.x === from.x && to.y === from.y));
const isWeak = ({ line }: PlacedLine): boolean => line.number === null;

const atRest = ({ id, x, y, restR }: EndStand): LensDisc => ({ id, x, y, r: restR });

/**
 * Plans the lens's lines over this frame's marks. A line's bow, its number or stub and the names of its
 * ends take their places together once the camera has landed (`arrangeLines`), and stand until the
 * camera, the free map or the lines change: pointing at something or choosing a line moves nothing.
 * O(lines × (names + marks)).
 */
export function planLines(given: LinePlanInput): LensLinePlan {
  const { set, ends = [] } = given;
  standOn(set, endsStanding(given));
  const placed = set.lines.flatMap((line) => placedLine(line, given) ?? []);
  const curved = placed.filter((entry) => entry.to !== null && !isOneDisc(entry));
  const isArranging = (!set.isArranged || ends.some(({ id }) => id !== given.pointed && !set.sides.has(id))) && placed.length > 0 && (given.reducedMotion || !given.isMoving || curved.some(({ held }) => !held.bow));
  if (isArranging) {
    set.sides = arrange(curved, given);
    set.isArranged = !given.isMoving;
    set.wake();
  }
  layCurves(curved);
  const input = { ...given, scene: { ...given.scene, names: namesSeated(given.scene.names, ends, set.sides) } };
  const plan = new PlanInProgress(input, curved.filter(({ held }) => visiblePart(held.still, input.scene.free) !== null).map(({ held }) => held.still), isArranging);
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
  const { curves, stubs, numbers } = plan;
  const paintOrder = (a: DrawnCurve | DrawnNumber, b: DrawnCurve | DrawnNumber) =>
    Number(a.key === set.chosen) - Number(b.key === set.chosen) || (b.line.number ?? Infinity) - (a.line.number ?? Infinity) || 0;
  return { set, curves: curves.sort(paintOrder), stubs, numbers: numbers.sort(paintOrder), yieldBoxes: yieldBoxesOf(plan, set) };
}

/** What the lines of this map stand on, waiting or drawn: their names are placed before the lines take their places round them. */
function endsStanding({ set, stands }: LinePlanInput): Set<string> {
  return new Set(set.lines.flatMap(({ from, to }) => {
    const ends = [from, ...(to === null ? [] : [to])].map((id) => stands.get(id)?.id);
    return ends.every((id) => id !== undefined) ? ends : [];
  }));
}

/** The line where its ends stand, or null while an end has no place on this map or the camera has yet to land. */
function placedLine(line: MapLensLine, { set, stands, isSettled, isMoving, ramp, pointed, restInk, now, reducedMotion }: LinePlanInput): PlacedLine | null {
  const key = lineKey(line);
  const held = set.held.get(key)!;
  const from = stands.get(line.from);
  const to = line.to === null ? null : stands.get(line.to);
  if (!from || to === undefined) return null;
  if (held.bornAt === null) {
    if (!isSettled) return null;
    held.bornAt = now;
    held.isProvisional = isMoving;
  }
  const state = lineState({ key, stands: to === null ? [from.id] : [from.id, to.id], chosen: set.chosen, pointed, underPointer: set.underPointer });
  return {
    line, key, held, from, to,
    look: stepLook(held.look, state, { isWeak: line.number === null, restInk, now, reducedMotion }),
    alpha: reducedMotion ? ramp : Math.min(ramp, along(now, held.bornAt, MS.settle)),
  };
}

/** Chooses the lines' bows and the ends' sides for where the camera stands. A line placed in flight chooses as if new. */
function arrange(curved: readonly PlacedLine[], { set, scene, ends = [], isMoving }: LinePlanInput): NameSides {
  const lines = curved.map((entry) => ({
    from: atRest(entry.from), to: atRest(entry.to!), path: entry.held.still, held: entry.held.isProvisional ? null : entry.held.bow, hasNumber: !isWeak(entry),
  }));
  const wasProvisional = curved.some(({ held }) => held.isProvisional && held.bow);
  const { bows, sides } = arrangeLines(lines, ends, scene, wasProvisional ? new Map() : set.sides);
  curved.forEach(({ held }, k) => {
    if (held.isProvisional && held.bow) held.number = null;
    held.bow = bows[k]!;
    held.isProvisional = isMoving && held.isProvisional;
  });
  // An end out of sight keeps its side for when it comes back.
  const all = new Map([...[...set.sides].filter(([id]) => set.stands.has(id)), ...sides]);
  return sameSides(set.sides, all) ? set.sides : all;
}

const sameSides = (a: NameSides, b: NameSides): boolean => a.size === b.size && [...a].every(([id, side]) => b.get(id) === side);

/** Lays every line at the bow it holds, between the discs as drawn and as they rest. */
function layCurves(curved: readonly PlacedLine[]): void {
  for (const { held, from, to } of curved) {
    bowInto(held.path, from, to!, held.bow!);
    bowInto(held.still, atRest(from), atRest(to!), held.bow!);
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
  readonly #heads: readonly Box[];
  /** Whether what stands badly may take another place this frame. */
  readonly #isArranging: boolean;

  constructor(input: LinePlanInput, paths: readonly ArcPath[], isArranging: boolean) {
    this.#input = input;
    this.#paths = paths;
    this.#heads = paths.map(headOf);
    this.#isArranging = isArranging;
  }

  #placedBut(own: ArcPath | null): Placed {
    return { numbers: this.#taken, heads: this.#heads, lines: this.#paths.filter((path) => path !== own) };
  }

  /** A line with no piece in the free map is not drawn, nor one whose number the map cannot show. */
  addCurve(entry: PlacedLine): void {
    const { scene } = this.#input;
    const { line, key, held, look, alpha } = entry;
    if (visiblePart(held.still, scene.free) === null) return;
    if (!isWeak(entry)) {
      const found = this.#staysAtDisc(held.number) ? null : numberOnLine(held.still, held.number, scene, this.#placedBut(held.still));
      if (found) {
        held.number = found.place;
        this.#number(entry, found.box, pressRound(found.box));
      } else if (!this.#numberBeside(entry)) return;
    }
    this.curves.push({ line, key, path: held.path, look, alpha, isWeak: isWeak(entry) });
  }

  addOnDisc(entry: PlacedLine): void {
    const { scene, nameGapPx } = this.#input;
    if (isWeak(entry)) return;
    this.#numberAtDisc(entry, () => numberOnDisc(atRest(entry.from), scene, this.#placedBut(null), nameGapPx));
  }

  addSharedStub(mates: readonly PlacedLine[]): void {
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

  addWeakStub({ key, from, look, alpha }: PlacedLine): void {
    const stub = this.#placedStub(key, from, 0);
    if (stub) this.stubs.push({ stub, look, alpha, isWeak: true });
  }

  /** The stub by its disc at rest; only its near end gives way as the disc grows. */
  #placedStub(key: string, disc: EndStand, count: number): Stub | null {
    const { set, scene } = this.#input;
    const held = set.stubs.get(key) ?? null;
    const found = this.#staysAtDisc(held) ? null : placeStub(atRest(disc), count, held, scene, this.#placedBut(null), this.#isArranging);
    set.stubs.set(key, found?.place ?? { at: "disc" });
    if (!found) return null;
    const { stub } = found;
    const length = Math.hypot(stub.to.x - disc.x, stub.to.y - disc.y);
    const near = (disc.r + DISC_GAP_PX) / length;
    return { ...stub, from: { x: disc.x + (stub.to.x - disc.x) * near, y: disc.y + (stub.to.y - disc.y) * near } };
  }

  /** A number that found no place looks again only when the camera or the lines change, so it never hops on a map at rest. */
  #staysAtDisc(place: { at: string } | null): boolean {
    return place?.at === "disc" && !this.#input.isMoving && !this.#isArranging;
  }

  /** Whether the number found a place beside its disc. */
  #numberBeside(entry: PlacedLine): boolean {
    const { scene, nameGapPx } = this.#input;
    return this.#numberAtDisc(entry, () => numberBesideDisc(atRest(entry.from), scene, this.#placedBut(null), nameGapPx));
  }

  #numberAtDisc(entry: PlacedLine, find: () => Box | null): boolean {
    const { held, from } = entry;
    const stood = held.number?.at === "disc" && this.#staysAtDisc(held.number) ? held.number.offset : undefined;
    const box = stood ? boxAt({ x: from.x + stood.x, y: from.y + stood.y }, this.#input.scene.half) : find();
    if (!box) return false;
    const { x, y } = centreOf(box);
    held.number = { at: "disc", offset: { x: x - from.x, y: y - from.y } };
    this.#number(entry, box, pressByDisc(box, from));
    return true;
  }

  #number({ line, key, look, alpha }: PlacedLine, box: Box, press: Box): void {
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

function yieldBoxesOf({ curves, stubs, numbers }: Pick<LensLinePlan, "curves" | "stubs" | "numbers">, { held }: LensLineSet): Box[] {
  const boxes = numbers.map(({ box }) => box);
  const stills = curves.map(({ key }) => held.get(key)!.still);
  stills.forEach((one, k) => {
    for (const other of stills.slice(k + 1)) for (const point of crossingsOf(one, other)) boxes.push(boxAt(point, CROSSING_KEPT_HALF_PX));
  });
  for (const { path } of curves) {
    boxes.push(grown(headOf(path), HEAD_YIELD_PX));
    const points = pointsOn(path, LINE_YIELD_PIECES);
    const length = points.reduce((sum, p, k) => (k === 0 ? 0 : sum + Math.hypot(p.x - points[k - 1]!.x, p.y - points[k - 1]!.y)), 0);
    if (length < SHORT_LINE_PX) for (const point of points) boxes.push(boxAt(point, LINE_YIELD_PX));
  }
  for (const { stub: { from, to }, isWeak: endsInHead } of stubs) {
    if (endsInHead) boxes.push(grown(headBox(to, from), HEAD_YIELD_PX));
    for (let k = 0; k <= STUB_YIELD_PIECES; k += 1) {
      const share = k / STUB_YIELD_PIECES;
      boxes.push(boxAt({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }, LINE_YIELD_PX));
    }
  }
  return boxes;
}
