import { describe, expect, it } from "vitest";
import type { Box } from "../../../../dial/dial-shapes";
import { emptyArcPath, type ArcPath } from "../../../../flat-graph/marks";
import { bowInto } from "./bow";
import { boxAt, pointOn } from "./line-scene";
import { disc, FREE, HALF, name, NOTHING, sceneOf } from "./lines.fixture";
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
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), NOTHING))).toBe(0.5);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), { ...NOTHING, numbers: [at(0.5)] }))).toBe(0.42);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: [name("c", at(0.5), false)] }), NOTHING))).toBe(0.42);
  });

  it("takes the middle of the part in view", () => {
    const free = { ...FREE, maxX: 350 };
    const { x } = centre(numberOnLine(line, null, sceneOf([A, B], { free }), NOTHING)!.box);
    expect(x).toBeGreaterThan(260);
    expect(x).toBeLessThan(295);
    expect(numberOnLine(line, null, sceneOf([A, B], { free: { ...FREE, maxX: 100 } }), NOTHING)).toBeNull();
  });

  it("stands on another line before a dim name, and never on a lit name, a lit disc or within two px of a number", () => {
    // Every place is over a dim name but the middle, and only the middle is on another line.
    const across = emptyArcPath();
    const middle = pointOn(line, 0.5).x;
    const dimAround = [name("c", { ...FREE, maxX: middle - 9 }, false), name("d", { ...FREE, minX: middle + 9 }, false)];
    bowInto(across, disc("c", middle, 150), disc("d", middle + 1, 420), { side: "left", steps: 1 });
    across.c.x = middle;
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: dimAround }), { ...NOTHING, lines: [across] }))).toBe(0.5);
    const dimEverywhere = name("c", FREE, false);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: [dimEverywhere] }), { ...NOTHING, lines: [{ ...line }] }))).toBe(0.5);
    expect(numberOnLine(line, null, sceneOf([A, B], { names: [{ ...dimEverywhere, isLit: true }] }), NOTHING)).toBeNull();
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B, disc("c", 350, 274, 20)]), NOTHING))).not.toBe(0.5);
    const beside = { ...at(0.5), minX: at(0.5).maxX + 1, maxX: at(0.5).maxX + 16 };
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), { ...NOTHING, numbers: [beside] }))).not.toBe(0.5);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), { ...NOTHING, numbers: [{ ...beside, minX: at(0.5).maxX + 3 }] }))).toBe(0.5);
  });

  it("never covers an arrowhead, whatever else it would have to give up", () => {
    const head = { minX: at(0.5).maxX + 1, maxX: at(0.5).maxX + 9, minY: at(0.5).minY, maxY: at(0.5).maxY };
    const dimElsewhere = [name("c", { ...FREE, maxX: at(0.5).minX - 1 }, false), name("d", { ...FREE, minX: at(0.5).maxX + 1 }, false)];
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B], { names: dimElsewhere }), { ...NOTHING, heads: [head] }))).not.toBe(0.5);
    expect(shareOf(numberOnLine(line, null, sceneOf([A, B]), { ...NOTHING, heads: [{ ...head, minX: head.minX + 2 }] }))).toBe(0.5);
  });

  it("holds its share over a dim name and lets it go for a lit one", () => {
    const held = { at: "line", share: 0.66 } as const;
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B]), NOTHING))).toBe(0.66);
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B], { names: [name("c", at(0.66), false)] }), NOTHING))).toBe(0.66);
    expect(shareOf(numberOnLine(line, held, sceneOf([A, B], { names: [name("c", at(0.66), true)] }), NOTHING))).toBe(0.5);
  });
});

describe("the number of a line within one disc", () => {
  it("stands at the centre of a disc of eleven px, beside a smaller one", () => {
    expect(centre(numberOnDisc(disc("a", 200, 300, 11), sceneOf([]), NOTHING, 6)!)).toEqual({ x: 200, y: 300 });
    const { x, y } = centre(numberOnDisc(disc("a", 200, 300, 10.9), sceneOf([]), NOTHING, 6)!);
    expect(Math.hypot(x - 200, y - 300)).toBeCloseTo(10.9 + 6 + HALF);
  });

  it("stands beside a small disc over dim marks and names before it covers the disc, and never over a lit one", () => {
    const small = disc("a", 200, 300, 6);
    const dim = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => disc(`d${k}`, 200 + 20 * Math.cos((k * Math.PI) / 4), 300 + 20 * Math.sin((k * Math.PI) / 4), 5));
    const coversDisc = (box: Box) => box.minX < 206 && box.maxX > 194 && box.minY < 306 && box.maxY > 294;
    expect(coversDisc(numberOnDisc(small, sceneOf([small], { dim }), NOTHING, 6)!)).toBe(false);
    expect(coversDisc(numberOnDisc(small, sceneOf([small, ...dim]), NOTHING, 6)!)).toBe(true);
  });

  it("steps out of a number already there", () => {
    const big = disc("a", 200, 300, 16);
    const first = numberOnDisc(big, sceneOf([]), NOTHING, 6)!;
    const second = numberOnDisc(big, sceneOf([]), { ...NOTHING, numbers: [first] }, 6)!;
    expect(first.minX - second.maxX).toBeCloseTo(2);
  });
});

describe("a stub to a folder", () => {
  const eight = [-45, -135, 45, 135, -90, 90, 180, 0];
  const between = [-22.5, -67.5, -157.5, -112.5, 22.5, 67.5, 157.5, 112.5];
  const placesAt = (angles: readonly number[]) => angles.flatMap((degrees) => [22, 40].map((length) => ({ degrees, length, box: stubAt(A, degrees, length, 1, HALF).row[0]! })));
  const litNamesAt = (angles: readonly number[]) => placesAt(angles).map(({ degrees, length, box }) => name(`${degrees}@${length}`, box, true));

  it("leaves up and to the right, 22 px long, four px off its disc", () => {
    const { stub, place } = placeStub(A, 1, null, sceneOf([A]), NOTHING)!;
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

  const placed = (more: Parameters<typeof sceneOf>[1], lines: readonly ArcPath[] = [], count = 1) => placeStub(A, count, null, sceneOf([A], more), { ...NOTHING, lines })?.place ?? null;
  const upRight = { minX: 210, maxX: 260, minY: 240, maxY: 292 };

  it("turns past a name at one angle, then grows before it gives a dim name up", () => {
    expect(placed({ names: [name("c", upRight, false)] })).toEqual({ at: "angle", degrees: -135, length: 22 });
    // A dim disc stands where each angle's number would at 22 px, and none where it would at 40.
    const near = [-45, -135, 45, 135, -90, 90, 180, 0].map((degrees) => centre(stubAt(A, degrees, 22, 1, HALF).row[0]!));
    expect(placed({ dim: near.map(({ x, y }, k) => disc(`d${k}`, x + (x - A.x) * 0.1, y + (y - A.y) * 0.1, 1)) })).toMatchObject({ degrees: -45, length: 40 });
    expect(placed({ names: [name("c", FREE, false)] })).toEqual({ at: "angle", degrees: -45, length: 22 });
  });

  it("keeps six px off every disc and dot while an angle allows it, over a dim name if it must", () => {
    // Every angle but straight up passes a dot at three px, and a dim name lies there.
    const dots = [-45, -135, 45, 135, 90, 180, 0].flatMap((degrees) => [22, 40].map((length) => {
      const { minX, maxY } = stubAt(A, degrees, length, 1, HALF).row[0]!;
      return disc(`${degrees}@${length}`, minX + HALF, maxY + 4, 1);
    }));
    const above = name("c", { minX: 190, maxX: 210, minY: 230, maxY: 288 }, false);
    expect(placed({ dim: dots, names: [above] })).toMatchObject({ degrees: -90 });
    expect(placed({ dim: dots, names: [{ ...above, isLit: true }] })).toEqual({ at: "angle", degrees: -45, length: 22 });
  });

  it("leaves a disc it came to touch only when it may move, and only for a place clear of every disc", () => {
    const held = { at: "angle", degrees: -45, length: 22 } as const;
    const { minX, maxY } = stubAt(A, -45, 22, 1, HALF).row[0]!;
    const near = sceneOf([A], { dim: [disc("d", minX + HALF, maxY + 4, 1)] });
    expect(placeStub(A, 1, held, near, NOTHING)!.place).toEqual(held);
    expect(placeStub(A, 1, held, near, NOTHING, true)!.place).not.toEqual(held);
    const everywhere = sceneOf([A], { dim: [disc("d", A.x, A.y, 60)] });
    expect(placeStub(A, 1, { ...held, degrees: 90 }, everywhere, NOTHING, true)!.place).toMatchObject({ degrees: 90 });
  });

  it("puts no number or dash on a concept it does not lead to, and lets go of a place one came under", () => {
    const concept = disc("concept", A.x + 48, A.y - 48, 22);
    const elsewhere = litNamesAt(eight.slice(1));
    const held = { at: "angle", degrees: -45, length: 40 } as const;
    const crowded = (more: { domains?: string[]; concepts?: string[] }) => sceneOf([A], { dim: [concept], names: elsewhere, ...more });
    expect(placeStub(A, 1, held, crowded({}), NOTHING)!.place).toEqual(held);
    expect(placeStub(A, 1, held, crowded({ domains: [concept.id] }), NOTHING)?.place).not.toEqual(held);
    expect(placeStub(A, 1, held, crowded({ concepts: [concept.id] }), NOTHING)?.place).not.toEqual(held);
    expect(placeStub(A, 1, null, sceneOf([A], { dim: [{ ...concept, x: A.x, y: A.y, r: 90 }], concepts: [concept.id] }), NOTHING)).toBeNull();
    const { from, to, row } = stubAt(A, -45, 40, 1, HALF);
    const underDash = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const underNumber = { x: row[0]!.maxX, y: row[0]!.minY };
    for (const at of [underDash, underNumber]) {
      const small = { ...concept, ...at, r: 3 };
      expect(placeStub(A, 1, held, sceneOf([A], { dim: [small] }), NOTHING)!.place).toEqual(held);
      expect(placeStub(A, 1, held, sceneOf([A], { dim: [small], concepts: [concept.id] }), NOTHING)!.place).not.toEqual(held);
    }
  });

  it("touches a dot only once no angle at either length is free of every dot", () => {
    // A dot stands under every number but the last one tried, which passes a dot at one px and lies on a dim name.
    const rows = placesAt([...between, ...eight]);
    const last = rows.at(-1)!;
    const under = rows.slice(0, -1).map(({ degrees, length, box }) => disc(`${degrees}@${length}`, centre(box).x, centre(box).y + 4, 1));
    const beside = disc("beside", centre(last.box).x, last.box.maxY + 2, 1);
    const names = [name("c", last.box, false)];
    expect(placed({ dim: [...under, beside], names })).toEqual({ at: "angle", degrees: 0, length: 40 });
    expect(placed({ dim: [...under, { ...beside, y: last.box.maxY }], names })).toEqual({ at: "angle", degrees: -45, length: 22 });
  });

  it("tries the angles between only once the eight have failed clear of every disc, before it touches a dot", () => {
    const dotsUnder = (angles: readonly number[]) => placesAt(angles).map(({ degrees, length, box }) => disc(`${degrees}@${length}`, centre(box).x, centre(box).y, 1));
    expect(placed({ dim: dotsUnder(eight.slice(0, -1)) })).toMatchObject({ degrees: 0 });
    expect(between).toContain((placed({ dim: dotsUnder(eight) }) as { degrees: number }).degrees);
    expect(placed({ dim: dotsUnder([...eight, ...between]) })).toEqual({ at: "angle", degrees: -45, length: 22 });
    expect(between).toContain((placed({ names: litNamesAt(eight), dim: dotsUnder(between) }) as { degrees: number }).degrees);
  });

  it("ends clear of an arrowhead, its dashes too", () => {
    const tip = stubAt(A, -45, 22, 1, HALF);
    const middle = { x: (tip.from.x + tip.to.x) / 2, y: (tip.from.y + tip.to.y) / 2 };
    expect(placeStub(A, 1, null, sceneOf([A]), { ...NOTHING, heads: [boxAt(middle, 2)] })!.place).not.toMatchObject({ degrees: -45 });
    expect(placeStub(A, 1, null, sceneOf([A]), { ...NOTHING, heads: [tip.row[0]!] })!.place).not.toEqual({ at: "angle", degrees: -45, length: 22 });
  });

  it("finds no place among lit names or where nothing is in view", () => {
    expect(placed({ names: [name("c", FREE, true)] })).toBeNull();
    expect(placed({ free: { minX: 190, maxX: 210, minY: 290, maxY: 310 } })).toBeNull();
  });

  it("ends the weaker line's 40 px in no number", () => {
    const { stub } = placeStub(A, 0, null, sceneOf([A]), NOTHING)!;
    expect(stub.row).toEqual([]);
    expect(Math.hypot(stub.to.x - stub.from.x, stub.to.y - stub.from.y)).toBeCloseTo(40);
  });

  it("holds its angle until a lit name comes to stand there", () => {
    const held = { at: "angle", degrees: 45, length: 40 } as const;
    expect(placeStub(A, 1, held, sceneOf([A]), NOTHING)!.place).toEqual(held);
    const there = { minX: 205, maxX: 260, minY: 305, maxY: 360 };
    expect(placeStub(A, 1, held, sceneOf([A], { names: [name("c", there, false)] }), NOTHING)!.place).toEqual(held);
    expect(placeStub(A, 1, held, sceneOf([A], { names: [name("c", there, true)] }), NOTHING)!.place).toEqual({ at: "angle", degrees: -45, length: 22 });
  });
});
