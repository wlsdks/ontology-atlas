import { describe, expect, it } from "vitest";
import type { NameSide } from "../../../../dial/dial-shapes";
import { emptyArcPath } from "../../../../flat-graph/marks";
import { arcCrossesBox } from "../../../../flat-graph/names/lit-lines";
import { arrangeLines } from "./arrange-lines";
import { bowInto, type Bow } from "./bow";
import { disc, FREE, name, sceneOf } from "./lines.fixture";
import { headOf } from "./line-scene";
import { overlaps } from "../rank-tag";
import { groundFaults, seatBox, seatNames, type EndName } from "./name-seats";

const A = disc("a", 200, 300);
const B = disc("b", 500, 300);
const endName = (of: { id: string; x: number; y: number }, more: Partial<EndName> = {}): EndName =>
  ({ id: of.id, at: of, width: 100, height: 17, reach: 10, drawn: "right", sides: ["right", "left", "below", "above"], ...more });
const pathOf = (a: typeof A, b: typeof A, bow: Bow = { side: "left", steps: 1 }) => {
  const path = emptyArcPath();
  bowInto(path, a, b, bow);
  return path;
};
const none = new Map<string, NameSide>();
const seats = (ends: EndName[], paths: ReturnType<typeof pathOf>[], more: { scene?: Parameters<typeof sceneOf>[1]; held?: Map<string, NameSide> } = {}) =>
  seatNames(ends, groundFaults(ends, sceneOf([A, B], more.scene)), paths, more.held ?? none);

describe("the side an end's name takes", () => {
  it("is the one it was drawn on while nothing is there, and off an arrowhead or a line's start else", () => {
    expect(seats([endName(B)], [pathOf(A, B)]).get("b")).toBe("right");
    expect(seats([endName(B, { drawn: "left" })], [pathOf(A, B)]).get("b")).toBe("right");
    expect(seats([endName(A)], [pathOf(A, B)]).get("a")).not.toBe("right");
  });

  it("is off the lit names, the titles, the lit discs and the free map's edge", () => {
    const right = name("c", { minX: 520, maxX: 560, minY: 290, maxY: 310 }, true);
    expect(seats([endName(B)], [], { scene: { names: [right] } }).get("b")).toBe("left");
    expect(seats([endName(B)], [], { scene: { names: [{ ...right, isLit: false, isTitle: true }] } }).get("b")).toBe("left");
    expect(seats([endName(B)], [], { scene: { names: [{ ...right, isLit: false }] } }).get("b")).toBe("right");
    expect(seats([endName(B)], [], { scene: { free: { ...FREE, maxX: 590 } } }).get("b")).toBe("left");
    expect(seatNames([endName(B)], groundFaults([endName(B)], sceneOf([A, B, disc("c", 560, 300)])), [], none).get("b")).toBe("left");
  });

  it("leaves a side to the name that has no other", () => {
    const near = disc("c", 500, 330);
    // Only below is free for the second, and the first would take it by its order of sides.
    const first = endName(B, { sides: ["below", "above"], drawn: "below" });
    const second = endName(near, { sides: ["above"], drawn: "above" });
    const taken = seats([first, second], []);
    expect([taken.get("b"), taken.get("c")]).toEqual(["above", "above"]);
  });

  it("is held over a dim disc or a crossing line, and let go for an arrowhead", () => {
    const held = new Map<string, NameSide>([["b", "left"]]);
    expect(seats([endName(B)], [], { held }).get("b")).toBe("left");
    expect(seats([endName(B)], [], { held, scene: { dim: [disc("d", 450, 300)] } }).get("b")).toBe("left");
    expect(seats([endName(B)], [pathOf(A, B)], { held }).get("b")).not.toBe("left");
  });

  it("carries a domain's census below its disc only", () => {
    const title = endName(B, { sides: ["below", "above"], drawn: "below", withCensus: { width: 160, height: 34 } });
    expect(seatBox(title, "below")).toMatchObject({ minX: 420, maxY: 344 });
    expect(seatBox(title, "above")).toMatchObject({ minX: 450, minY: 273 });
  });
});

describe("the lines and their ends' names together", () => {
  const between = (held: Bow | null, to = B) => ({ from: A, to, path: emptyArcPath(), held, hasNumber: true });

  it("bows another way when no side of an end leaves its arrowhead in sight", () => {
    // The name leaves the right, where the bow was chosen round it, for the left, where a low bow ends.
    const near = disc("near", 330, 300);
    const only = endName(near, { sides: ["left"], drawn: "right", height: 15 });
    const alone = arrangeLines([between(null, near)], [], sceneOf([A, near]), none).bows[0]!;
    const line = between(null, near);
    const { bows, sides } = arrangeLines([line], [only], sceneOf([A, near]), none);
    expect(bows[0]).not.toEqual(alone);
    expect(overlaps(headOf(line.path), seatBox(only, sides.get("near")!))).toBe(false);
  });

  it("bows a line another way, over names if it must, rather than leave an arrowhead on another line", () => {
    const [c, d] = [disc("c", 440, 100), disc("d", 460, 300)];
    const under = ["m", "n"].map((id) => name(id, { minX: 280, maxX: 320, minY: 305, maxY: 360 }, true));
    const through = { ...between({ side: "left", steps: 1 }, d), from: c };
    const line = between(null);
    arrangeLines([line, through], [], sceneOf([A, B, c, d], { names: under }), none);
    expect([arcCrossesBox(through.path, headOf(line.path)), arcCrossesBox(line.path, headOf(through.path))]).toEqual([false, false]);
  });

  it("changes a held bow's rise when it has come to run badly, and never its side", () => {
    const held: Bow = { side: "left", steps: 1 };
    const { bows } = arrangeLines([between(held)], [], sceneOf([A, B, disc("c", 350, 274)]), none);
    expect(bows[0]).toEqual({ side: "left", steps: 2 });
    expect(arrangeLines([between(held)], [], sceneOf([A, B], { dim: [disc("c", 350, 274)] }), none).bows[0]).toEqual(held);
  });
});
