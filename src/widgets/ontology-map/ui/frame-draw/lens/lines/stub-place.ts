import type { Box, Point } from "../../../../dial/dial-shapes";
import type { LensDisc } from "../rank-tag";
import { boxAt, dashFits, headBox, numberFits, type Concession, type LineScene, type Placed } from "./line-scene";
import { DISC_GAP_PX, ROW_GAP_PX, STUB_ANGLES, STUB_ANGLES_BETWEEN, STUB_CLEAR_TRIES_PX, STUB_LONG_PX, STUB_PX } from "./line-values";

/** Where a disc's stub was given its place: an angle and a length, or none, its numbers beside the disc. */
export type StubPlace = { at: "angle"; degrees: number; length: number } | { at: "disc" };

export interface Stub {
  from: Point;
  to: Point;
  /** One box a number, left to right; none on the weaker line's stub, which ends in an arrowhead. */
  row: Box[];
}

interface StubConcession {
  dash: Concession;
  number: Concession;
}

/** A stub gives up dim names and discs first, then its dashes cross a line, then a number stands on one. */
const TOUCHING: readonly StubConcession[] = [
  { dash: { overLine: false, overDim: false }, number: { overLine: false, overDim: false } },
  { dash: { overLine: false, overDim: true }, number: { overLine: false, overDim: true } },
  { dash: { overLine: true, overDim: true }, number: { overLine: false, overDim: true } },
  { dash: { overLine: true, overDim: true }, number: { overLine: true, overDim: true } },
];
const LAST_CONCESSION = TOUCHING.at(-1)!;
/** The same in air of every disc, which comes first; a number on another line would read as that line's, so it is not among them. */
const CLEAR: readonly (readonly StubConcession[])[] = STUB_CLEAR_TRIES_PX.map((clearPx) =>
  TOUCHING.filter(({ number }) => !number.overLine).map(({ dash, number }) => ({ dash: { ...dash, clearPx }, number: { ...number, clearPx } })));

/** The angles between are tried clear of every disc before a dot is given up, and only once the others all failed so. */
const ANGLE_TRIES: readonly (readonly number[])[] = [STUB_ANGLES, STUB_ANGLES_BETWEEN];

/** How far past the dashes' end a slanted stub's first number begins, against half its side. */
const SLANTED_ROW_SHARE = 0.35;
const LEVEL = 0.01;

/** The stub leaving `disc` at `degrees` with `count` numbers in a row at its end, growing away from the disc. O(count). */
export function stubAt(disc: LensDisc, degrees: number, length: number, count: number, half: number): Stub {
  const turn = (degrees * Math.PI) / 180;
  const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  const start = disc.r + DISC_GAP_PX;
  const from = { x: disc.x + ux * start, y: disc.y + uy * start };
  const to = { x: from.x + ux * length, y: from.y + uy * length };
  const outward = ux < -LEVEL ? -1 : 1;
  const isFlat = Math.abs(uy) < LEVEL;
  const isUpright = Math.abs(ux) < LEVEL;
  const x = to.x + outward * half * (isFlat ? 1 : isUpright ? 0 : SLANTED_ROW_SHARE);
  const y = to.y + (isFlat ? 0 : Math.sign(uy) * half);
  const row = Array.from({ length: count }, (_, k) => boxAt({ x: x + outward * k * (half * 2 + ROW_GAP_PX), y }, half));
  return { from, to, row: outward < 0 ? row.reverse() : row };
}

function stubFits(stub: Stub, own: string, scene: LineScene, placed: Placed, { dash, number }: StubConcession): boolean {
  const ends = stub.row.length > 0 ? stub.row : [headBox(stub.to, stub.from)];
  return ends.every((box) => numberFits(box, scene, placed, number, own)) && dashFits(stub.from, stub.to, own, scene, placed, dash);
}

/** The same scene with only the discs a stub of `disc` could come near, so that its many tries read few. O(discs). */
function withinReach(scene: LineScene, disc: LensDisc, count: number): LineScene {
  const reach = disc.r + DISC_GAP_PX + STUB_LONG_PX + (count + 1) * (scene.half * 2 + ROW_GAP_PX) + Math.max(...STUB_CLEAR_TRIES_PX);
  let near: readonly LensDisc[] | null = null;
  return { ...scene, discs: () => (near ??= scene.discs().filter(({ x, y, r }) => Math.hypot(x - disc.x, y - disc.y) < reach + r)) };
}

/**
 * The stub leaving `disc` with `count` numbers: where `held` put it while that place breaks no rule,
 * else the first angle that is free with the least given up. A stub that may move leaves a held place
 * that touches a disc for one clear of every disc. Null when no place is free. O(angles × scene).
 */
export function placeStub(disc: LensDisc, count: number, held: StubPlace | null, whole: LineScene, placed: Placed, mayMove = false): { stub: Stub; place: StubPlace } | null {
  const scene = withinReach(whole, disc, count);
  const fits = (stub: Stub, concession: StubConcession) => stubFits(stub, disc.id, scene, placed, concession);
  const lengths = count === 0 ? [STUB_LONG_PX] : [STUB_PX, STUB_LONG_PX];
  const firstAmong = (concessions: readonly StubConcession[], angles: readonly number[]) => {
    for (const concession of concessions) for (const length of lengths) for (const degrees of angles) {
      const stub = stubAt(disc, degrees, length, count, scene.half);
      if (fits(stub, concession)) return { stub, place: { at: "angle", degrees, length } as const };
    }
    return null;
  };
  const stood = held?.at === "angle" ? { stub: stubAt(disc, held.degrees, held.length, count, scene.half), place: held } : null;
  const stays = stood !== null && fits(stood.stub, LAST_CONCESSION);
  if (stays && !mayMove) return stood;
  for (const angles of ANGLE_TRIES) for (const concessions of CLEAR) {
    if (stood && concessions.some((concession) => fits(stood.stub, concession))) return stood;
    const found = firstAmong(concessions, angles);
    if (found) return found;
  }
  return stays ? stood : firstAmong(TOUCHING, STUB_ANGLES) ?? firstAmong(TOUCHING, STUB_ANGLES_BETWEEN);
}
