import { describe, expect, it } from "vitest";
import { emptyArcPath, type ArcPath } from "../../../../flat-graph/marks";
import type { LensDisc } from "../rank-tag";
import { bowFaults, bowInto, chooseBow, type Bow, type LaidLine } from "./bow";
import { gapToCurve, pointOn } from "./line-scene";
import { disc, name, sceneOf } from "./lines.fixture";

const LEFT: Bow = { side: "left", steps: 1 };
const pathOf = (a: LensDisc, b: LensDisc, bow: Bow): ArcPath => {
  const path = emptyArcPath();
  bowInto(path, a, b, bow);
  return path;
};
const laid = (a: LensDisc, b: LensDisc, bow: Bow): LaidLine => ({ from: a.id, to: b.id, bow, path: pathOf(a, b, bow) });

const A = disc("a", 200, 300);
const B = disc("b", 500, 300);
const chosen = (scene = sceneOf([A, B]), before: LaidLine[] = [], [from, to] = [A, B]) => chooseBow(emptyArcPath(), from, to, scene, before);

const faults = (a: LensDisc, b: LensDisc, bow: Bow, before: LaidLine[]) => bowFaults(pathOf(a, b, bow), bow, a.id, b.id, sceneOf([a, b]), before);

describe("a lens line's bow", () => {
  it("stands four px off each disc and rises 26 px over the straight line, left of its travel", () => {
    const path = pathOf(A, B, LEFT);
    expect(Math.hypot(path.a.x - A.x, path.a.y - A.y)).toBeCloseTo(A.r + 4);
    expect(Math.hypot(path.b.x - B.x, path.b.y - B.y)).toBeCloseTo(B.r + 4);
    expect(path.c.y).toBeCloseTo(300 - 26 * 2);
    expect(pathOf(B, A, LEFT).c.y).toBeCloseTo(300 + 26 * 2);
  });

  it("rises with a long line, and once more with each step", () => {
    const far = disc("far", 1200, 300);
    expect(pathOf(A, far, LEFT).c.y).toBeCloseTo(300 - 1000 * 0.08 * 2);
    expect(pathOf(A, B, { side: "right", steps: 2 }).c.y).toBeCloseTo(300 + 26 * 2 * 2);
  });

  it("still arches between discs that all but touch", () => {
    const near = disc("near", 214, 300);
    expect(pointOn(pathOf(A, near, LEFT), 0.5).y).toBeLessThan(A.y - A.r - 4);
  });

  it("goes left on an empty map", () => {
    expect(chosen()).toEqual(LEFT);
  });

  it("goes to the other side of a lit name, and passes a dim one only at more cost than the other side", () => {
    const over = { minX: 330, maxX: 370, minY: 268, maxY: 284 };
    expect(chosen(sceneOf([A, B], { names: [name("c", over, true)] })).side).toBe("right");
    expect(chosen(sceneOf([A, B], { names: [name("c", over, false)] })).side).toBe("right");
  });

  it("keeps six px off a third lit disc, and lies over a dim one where the other way is worse", () => {
    const near = disc("near", 350, 264);
    expect(gapToCurve(pathOf(A, B, LEFT), near)).toBeGreaterThan(near.r);
    expect(chosen(sceneOf([A, B, near])).side).toBe("right");
    const under = disc("dim", 350, 274);
    const litBelow = disc("lit", 350, 326);
    expect(chosen(sceneOf([A, B, litBelow], { dim: [under], names: [] }))).toEqual({ side: "left", steps: 1 });
  });

  const OVER = { minX: 330, maxX: 370, minY: 268, maxY: 284 };
  const title = (box: typeof OVER) => ({ ...name("domain:d", box, false), isTitle: true });

  it("runs through a dim name sooner than through a title", () => {
    const early = { minX: 240, maxX: 270, minY: 275, maxY: 292 };
    const below = name("d", { ...early, minY: 308, maxY: 325 }, false);
    expect(chosen(sceneOf([A, B], { names: [name("c", early, false), below] })).side).toBe("left");
    expect(chosen(sceneOf([A, B], { names: [title(early), below] })).side).toBe("right");
  });

  it("counts a title and the census under it once", () => {
    const cost = (names: ReturnType<typeof title>[]) => bowFaults(pathOf(A, B, LEFT), LEFT, "a", "b", sceneOf([A, B], { names }), []);
    expect(cost([title(OVER), title(OVER)])).toBe(cost([title(OVER)]));
  });

  it("sets its number beside a title and not on it", () => {
    const justOver = { minX: 330, maxX: 370, minY: 250, maxY: 269 };
    expect(chosen(sceneOf([A, B], { names: [title(justOver)] })).side).toBe("right");
    expect(chosen(sceneOf([A, B], { names: [name("c", justOver, false)] })).side).toBe("left");
  });

  it("lies over a concept's disc sooner than over a domain's", () => {
    const dim = [disc("over", 350, 272), disc("under", 350, 328)];
    expect(chosen(sceneOf([A, B], { dim })).side).toBe("left");
    expect(chosen(sceneOf([A, B], { dim, domains: ["over"] })).side).toBe("right");
  });

  it("never lies on its opposite line", () => {
    const there = laid(A, B, LEFT);
    expect(chosen(sceneOf([A, B]), [there], [B, A])).toEqual(LEFT);
    // Its own left runs through three lit names, and still wins over the curve of the way there.
    const names = [320, 350, 380].map((x) => name(`c${x}`, { minX: x - 8, maxX: x + 8, minY: 312, maxY: 420 }, true));
    expect(chosen(sceneOf([A, B], { names }), [there], [B, A])).not.toEqual({ side: "right", steps: 1 });
    expect(faults(B, A, { side: "right", steps: 1 }, [there])).toBeGreaterThanOrEqual(1000);
  });

  it("turns away from the map's edge when its number would fall outside", () => {
    const top = [disc("a", 200, 20), disc("b", 500, 20)] as const;
    expect(chooseBow(emptyArcPath(), top[0], top[1], sceneOf([...top]), []).side).toBe("right");
    const chrome = [{ minX: 300, maxX: 400, minY: 260, maxY: 290 }];
    expect(chosen(sceneOf([A, B], { obstacles: chrome })).side).toBe("right");
  });

  it("counts a number on an arrowhead and two heads that meet as heavily as they hide the way a line goes", () => {
    const near = disc("near", 240, 300);
    const plain = faults(A, B, LEFT, []);
    expect(faults(A, near, LEFT, [])).toBeGreaterThanOrEqual(200);
    expect(faults(A, near, { side: "left", steps: 2 }, [])).toBeLessThan(200);
    const top = pointOn(pathOf(A, B, LEFT), 0.5);
    // It ends at the first line's number.
    expect(faults(A, B, LEFT, [laid(disc("c", top.x, 60), disc("d", top.x, top.y + 8), LEFT)]) - plain).toBeGreaterThanOrEqual(200);
    // It meets the first line at its arrowhead and nowhere else, once with its own arrowhead and once with its start.
    const far = disc("e", 560, 60);
    expect(faults(A, B, LEFT, [laid(far, B, { side: "right", steps: 2 })]) - faults(A, B, LEFT, [])).toBe(60);
    expect(faults(A, B, LEFT, [laid(B, far, { side: "left", steps: 2 })]) - faults(A, B, LEFT, [])).toBe(15);
  });

  it("does not cross another line where the other side is free", () => {
    // It runs through the left bow far from either number, so the crossing alone decides.
    const across = laid(disc("d", 440, 300), disc("c", 440, 180), { side: "right", steps: 1 });
    expect(faults(A, B, LEFT, [across]) - faults(A, B, LEFT, [])).toBe(10);
    expect(chosen(sceneOf([A, B]), [across]).side).toBe("right");
  });

  it("counts running over another's arrowhead, or being run over at its own, far above a crossing", () => {
    const through = laid(disc("c", 470, 100), disc("d", 440, 296), LEFT);
    expect(faults(A, B, LEFT, [through]) - faults(A, B, LEFT, [])).toBeGreaterThanOrEqual(60);
  });

  it("tries a third step only where the ends stand close", () => {
    const wall = (x: number) => [name("n", { minX: x - 6, maxX: x + 6, minY: 238, maxY: 362 }, true)];
    const near = disc("near", 290, 300);
    expect(chooseBow(emptyArcPath(), A, near, sceneOf([A, near], { names: wall(245) }), []).steps).toBe(3);
    expect(chosen(sceneOf([A, B], { names: wall(350) })).steps).toBe(1);
  });
});
