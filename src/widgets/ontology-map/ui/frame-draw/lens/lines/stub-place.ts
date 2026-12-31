import type { Box, Point } from "../../../../dial/dial-shapes";
import type { ArcPath } from "../../../../flat-graph/marks";
import type { LensDisc } from "../rank-tag";
import { boxAt, dashFits, numberFits, type Concession, type LineScene } from "./line-scene";
import { DISC_GAP_PX, HEAD_PX, ROW_GAP_PX, STUB_ANGLES, STUB_LONG_PX, STUB_PX } from "./line-values";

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
const CONCESSIONS: readonly StubConcession[] = [
  { dash: { overLine: false, overDim: false }, number: { overLine: false, overDim: false } },
  { dash: { overLine: false, overDim: true }, number: { overLine: false, overDim: true } },
  { dash: { overLine: true, overDim: true }, number: { overLine: false, overDim: true } },
  { dash: { overLine: true, overDim: true }, number: { overLine: true, overDim: true } },
];
const LAST_CONCESSION = CONCESSIONS.at(-1)!;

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

function stubFits(stub: Stub, own: string, scene: LineScene, numbers: readonly Box[], otherLines: readonly ArcPath[], { dash, number }: StubConcession): boolean {
  const ends = stub.row.length > 0 ? stub.row : [boxAt(stub.to, HEAD_PX / 2)];
  return ends.every((box) => numberFits(box, scene, numbers, otherLines, number)) && dashFits(stub.from, stub.to, own, scene, otherLines, dash);
}

/**
 * The stub leaving `disc` with `count` numbers: where `held` put it while that place breaks no rule,
 * else the first angle that is free with the least given up. Null when none is. O(angles × scene).
 */
export function placeStub(disc: LensDisc, count: number, held: StubPlace | null, scene: LineScene, numbers: readonly Box[], otherLines: readonly ArcPath[]): { stub: Stub; place: StubPlace } | null {
  if (held?.at === "angle") {
    const stub = stubAt(disc, held.degrees, held.length, count, scene.half);
    if (stubFits(stub, disc.id, scene, numbers, otherLines, LAST_CONCESSION)) return { stub, place: held };
  }
  const lengths = count === 0 ? [STUB_LONG_PX] : [STUB_PX, STUB_LONG_PX];
  for (const concession of CONCESSIONS) for (const length of lengths) for (const degrees of STUB_ANGLES) {
    const stub = stubAt(disc, degrees, length, count, scene.half);
    if (stubFits(stub, disc.id, scene, numbers, otherLines, concession)) return { stub, place: { at: "angle", degrees, length } };
  }
  return null;
}
