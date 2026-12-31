import { describe, expect, it } from "vitest";
import type { Box } from "../../../../dial/dial-shapes";
import { emptyArcPath } from "../../../../flat-graph/marks";
import { bowInto } from "./bow";
import { boxAt, pointOn } from "./line-scene";
import { disc, FREE, HALF, name, sceneOf } from "./lines.fixture";
import { numberOnDisc, numberOnLine } from "./number-place";
import { placeStub, stubAt } from "./stub-place";

const A = disc("a", 200, 300);
const B = disc("b", 500, 300);
const line = emptyArcPath();
bowInto(line, A, B, { side: "left", steps: 1 });
const at = (share: number): Box => boxAt(pointOn(line, share), HALF);
const centre = (box: Box) => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
const shareOf = (found: ReturnType<typeof numberOnLine>) => (found?.place.at === "line" ? found.place.share : null);

describe("a line's number", () => {
  it("stands in the middle, else at the next free share", () => {
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), [], []))).toBe(0.5);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), [at(0.5)], []))).toBe(0.42);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: [name("c", at(0.5), false)] }), [], []))).toBe(0.42);
  });

  it("takes the middle of the part in view", () => {
    const free = { ...FREE, maxX: 350 };
    const { x } = centre(numberOnLine(line, null, sceneOf([A, B], { free }), [], [])!.box);
    expect(x).toBeGreaterThan(260);
    expect(x).toBeLessThan(295);
    expect(numberOnLine(line, null, sceneOf([A, B], { free: { ...FREE, maxX: 100 } }), [], [])).toBeNull();
  });

  it("stands on another line before a dim name, and never on a lit name, a lit disc or within two px of a number", () => {
    // Every place is over a dim name but the middle, and only the middle is on another line.
    const across = emptyArcPath();
    const middle = pointOn(line, 0.5).x;
    const dimAround = [name("c", { ...FREE, maxX: middle - 9 }, false), name("d", { ...FREE, minX: middle + 9 }, false)];
    bowInto(across, disc("c", middle, 150), disc("d", middle + 1, 420), { side: "left", steps: 1 });
    across.c.x = middle;
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: dimAround }), [], [across]))).toBe(0.5);
    const dimEverywhere = name("c", FREE, false);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: [dimEverywhere] }), [], [{ ...line }]))).toBe(0.5);
    expect(numberOnLine(line, null, sceneOf([A, B], { names: [{ ...dimEverywhere, isLit: true }] }), [], [])).toBeNull();
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B, disc("c", 350, 274, 20)]), [], []))).not.toBe(0.5);
    const beside = { ...at(0.5), minX: at(0.5).maxX + 1, maxX: at(0.5).maxX + 16 };
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), [beside], []))).not.toBe(0.5);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), [{ ...beside, minX: at(0.5).maxX + 3 }], []))).toBe(0.5);
  });

  it("holds its share over a dim name and lets it go for a lit one", () => {
    const held = { at: "line", share: 0.66 } as const;
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B]), [], []))).toBe(0.66);
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B], { names: [name("c", at(0.66), false)] }), [], []))).toBe(0.66);
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B], { names: [name("c", at(0.66), true)] }), [], []))).toBe(0.5);
  });
});

describe("the number of a line within one disc", () => {
  it("stands at the centre of a disc of eleven px, beside a smaller one", () => {
    expect(centre(numberOnDisc(disc("a", 200, 300, 11), sceneOf([]), [], 6)!)).toEqual({ x: 200, y: 300 });
    const { x, y } = centre(numberOnDisc(disc("a", 200, 300, 10.9), sceneOf([]), [], 6)!);
    expect(Math.hypot(x - 200, y - 300)).toBeCloseTo(10.9 + 6 + HALF);
  });

  it("steps out of a number already there", () => {
    const big = disc("a", 200, 300, 16);
    const first = numberOnDisc(big, sceneOf([]), [], 6)!;
    const second = numberOnDisc(big, sceneOf([]), [first], 6)!;
    expect(first.minX - second.maxX).toBeCloseTo(2);
  });
});

describe("a stub to a folder", () => {
  it("leaves up and to the right, 22 px long, four px off its disc", () => {
    const { stub, place } = placeStub(A, 1, null, sceneOf([A]), [], [])!;
    expect(place).toEqual({ at: "angle", degrees: -45, length: 22 });
    expect(Math.hypot(stub.from.x - A.x, stub.from.y - A.y)).toBeCloseTo(A.r + 4);
    expect(stub.from.y).toBeLessThan(A.y);
    expect(stub.row).toHaveLength(1);
  });

  it("numbers a row left to right, four px apart, on whichever side it leaves", () => {
    for (const degrees of [-45, -135, -90, 180]) {
      const { row, to } = stubAt(A, degrees, 22, 3, HALF);
      expect(row[1]!.minX - row[0]!.maxX).toBeCloseTo(4);
      expect(row[2]!.minX - row[1]!.maxX).toBeCloseTo(4);
      const near = degrees === -135 || degrees === 180 ? row[2]! : row[0]!;
      expect(Math.abs(centre(near).x - to.x)).toBeLessThan(HALF + 0.01);
    }
  });

  const placed = (more: Parameters<typeof sceneOf>[1], lines: Parameters<typeof placeStub>[5] = [], count = 1) => placeStub(A, count, null, sceneOf([A], more), [], lines)?.place ?? null;
  const upRight = { minX: 210, maxX: 260, minY: 240, maxY: 292 };

  it("turns past a name at one angle, then grows before it gives a dim name up", () => {
    expect(placed({ names: [name("c", upRight, false)] })).toEqual({ at: "angle", degrees: -135, length: 22 });
    // A dim disc stands where each angle's number would at 22 px, and none where it would at 40.
    const near = [-45, -135, 45, 135, -90, 90, 180, 0].map((degrees) => centre(stubAt(A, degrees, 22, 1, HALF).row[0]!));
    expect(placed({ dim: near.map(({ x, y }, k) => disc(`d${k}`, x + (x - A.x) * 0.1, y + (y - A.y) * 0.1, 1)) })).toMatchObject({ degrees: -45, length: 40 });
    expect(placed({ names: [name("c", FREE, false)] })).toEqual({ at: "angle", degrees: -45, length: 22 });
  });

  it("finds no place among lit names or where nothing is in view", () => {
    expect(placed({ names: [name("c", FREE, true)] })).toBeNull();
    expect(placed({ free: { minX: 190, maxX: 210, minY: 290, maxY: 310 } })).toBeNull();
  });

  it("ends the weaker line's 40 px in no number", () => {
    const { stub } = placeStub(A, 0, null, sceneOf([A]), [], [])!;
    expect(stub.row).toEqual([]);
    expect(Math.hypot(stub.to.x - stub.from.x, stub.to.y - stub.from.y)).toBeCloseTo(40);
  });

  it("holds its angle until a lit name comes to stand there", () => {
    const held = { at: "angle", degrees: 45, length: 40 } as const;
    expect(placeStub(A, 1, held, sceneOf([A]), [], [])!.place).toEqual(held);
    const there = { minX: 205, maxX: 260, minY: 305, maxY: 360 };
    expect(placeStub(A, 1, held, sceneOf([A], { names: [name("c", there, false)] }), [], [])!.place).toEqual(held);
    expect(placeStub(A, 1, held, sceneOf([A], { names: [name("c", there, true)] }), [], [])!.place).toEqual({ at: "angle", degrees: -45, length: 22 });
  });
});
