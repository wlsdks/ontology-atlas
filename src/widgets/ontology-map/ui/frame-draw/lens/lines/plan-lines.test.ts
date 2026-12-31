import { describe, expect, it } from "vitest";
import { withChosenLine, nextLineSet, pointAtLine, type LensLineSet, type MapLensLine } from "./line-set";
import { disc, HALF, sceneOf } from "./lines.fixture";
import { lineAt, numberAt } from "./pick-lines";
import { planLines, type EndStand, type LinePlanInput } from "./plan-lines";

const DISCS = [disc("a", 200, 300), disc("b", 500, 300), disc("c", 800, 300), disc("big", 1000, 500, 16)];
const line = (from: string, to: string | null, number: MapLensLine["number"]): MapLensLine => ({ from, to, number });
const setOf = (lines: MapLensLine[], more: { before?: LensLineSet; chosen?: MapLensLine; wake?: () => void } = {}) =>
  nextLineSet(more.before ?? null, lines, more.chosen ?? null, { now: 0, wake: more.wake ?? (() => {}) });

/** Plans `set` with each end on the disc `folded` names for it, else its own. */
function plan(set: LensLineSet, { folded = {}, discs = DISCS, ...more }: Partial<LinePlanInput> & { folded?: Record<string, string>; discs?: EndStand[] } = {}) {
  const byId = new Map(discs.map((d) => [d.id, d]));
  const stands = new Map<string, EndStand>();
  for (const { from, to } of set.lines) for (const id of [from, to]) {
    const stand = id === null ? undefined : byId.get(folded[id] ?? id);
    if (id !== null && stand) stands.set(id, stand);
  }
  return planLines({
    set, scene: sceneOf([...new Set(stands.values())], { dim: [disc("dim", 40, 700)] }), stands, isSettled: true, isMoving: false, ramp: 1, pointed: null,
    restInk: 0.66, nameGapPx: 6, now: 5000, reducedMotion: true, ...more,
  });
}

describe("the lines a lens draws", () => {
  it("draws a line and its number, and one stub for the lines from one concept to folders", () => {
    const { curves, stubs, numbers } = plan(setOf([line("a", "b", 1), line("c", null, 2), line("c", null, 3), line("b", "a", null)]));
    expect(curves.map(({ key }) => key)).toEqual(["b>a", "a>b"]);
    expect(stubs).toHaveLength(1);
    expect(numbers.map(({ figure }) => figure)).toEqual([3, 2, 1]);
    const [second, third] = [2, 3].map((figure) => numbers.find((n) => n.figure === figure)!.box);
    expect(third!.minX - second!.maxX).toBeCloseTo(4);
  });

  it("gives a line to a folder nothing on the map but its number", () => {
    const set = setOf([line("a", null, 1)]);
    const drawn = plan(set);
    expect([...set.stands.keys()]).toEqual(["a"]);
    const { stub } = drawn.stubs[0]!;
    const middle = { x: (stub.from.x + stub.to.x) / 2, y: (stub.from.y + stub.to.y) / 2 };
    expect(lineAt(drawn, middle, 7)).toBeNull();
    expect(numberAt(drawn, { x: stub.from.x, y: stub.from.y })).toBeNull();
    const { box } = drawn.numbers[0]!;
    expect(numberAt(drawn, { x: box.minX, y: box.minY })?.line).toEqual(line("a", null, 1));
  });

  it("draws a folded end's line to the concept that holds it, and lights that one", () => {
    const set = setOf([line("a", "inner", 1)]);
    const { curves } = plan(set, { folded: { inner: "c" } });
    expect(Math.hypot(curves[0]!.path.b.x - 800, curves[0]!.path.b.y - 300)).toBeCloseTo(7 + 4);
    expect([...set.stands.keys()]).toEqual(["a", "c"]);
  });

  it("puts the number on the disc that holds both ends, with no line", () => {
    const { curves, numbers } = plan(setOf([line("x", "y", 1)]), { folded: { x: "big", y: "big" } });
    expect(curves).toEqual([]);
    const { box, press } = numbers[0]!;
    expect([(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]).toEqual([1000, 500]);
    expect(press).toEqual(box);
  });

  it("leaves out a line whose end this map does not place", () => {
    const { curves, stubs, numbers } = plan(setOf([line("a", "elsewhere", 1)]));
    expect([curves, stubs, numbers]).toEqual([[], [], []]);
  });

  it("waits for the camera to land, then holds the bow and the number's place through hover, choice and zoom", () => {
    const only = line("a", "b", 1);
    const set = setOf([only]);
    expect(plan(set, { isSettled: false }).curves).toEqual([]);
    plan(set);
    const { bow, number } = set.held.get("a>b")!;
    expect([bow, number]).toEqual([{ side: "left", steps: 1 }, { at: "line", share: 0.5 }]);
    // A dim disc now lies where the line runs: a new line would go the other way.
    const inTheWay = sceneOf(DISCS.slice(0, 2), { dim: [disc("dim", 350, 274, 12)] });
    plan(set, { scene: inTheWay, isSettled: false, isMoving: true, pointed: "a" });
    plan(withChosenLine(set, only), { scene: inTheWay });
    expect(set.held.get("a>b")).toMatchObject({ bow, number });
    const fresh = setOf([only]);
    plan(fresh, { scene: inTheWay });
    expect(fresh.held.get("a>b")!.bow).not.toEqual(bow);
  });

  it("brings a number back onto its line once a moving camera shows the line, and never on a map at rest", () => {
    const set = setOf([line("a", "b", 1)]);
    const hidden = sceneOf(DISCS.slice(0, 2), { free: { minX: 0, maxX: 222, minY: 0, maxY: 800 } });
    plan(set, { scene: hidden });
    expect(set.held.get("a>b")!.number).toMatchObject({ at: "disc" });
    plan(set);
    expect(set.held.get("a>b")!.number).toMatchObject({ at: "disc" });
    plan(set, { isMoving: true });
    expect(set.held.get("a>b")!.number).toEqual({ at: "line", share: 0.5 });
  });

  it("draws nothing of a line outside the free map, where no number can say whose it is", () => {
    const { curves, numbers } = plan(setOf([line("a", "b", 1), line("b", "a", null)]), { scene: sceneOf(DISCS.slice(0, 2), { free: { minX: 0, maxX: 1400, minY: 400, maxY: 800 } }) });
    expect([curves, numbers]).toEqual([[], []]);
    // Only the line's top shows, too thin a strip for its number.
    const strip = plan(setOf([line("a", "b", 1)]), { scene: sceneOf(DISCS.slice(0, 2), { free: { minX: 0, maxX: 1400, minY: 268, maxY: 280 } }) });
    expect([strip.curves, strip.numbers]).toEqual([[], []]);
  });

  it("chooses once more where the camera lands for a line the longest wait placed in flight, and never again", () => {
    const set = setOf([line("a", "b", 1)]);
    plan(set, { isMoving: true });
    expect(set.held.get("a>b")!.bow!.side).toBe("left");
    const litAbove = sceneOf(DISCS.slice(0, 2), { dim: [disc("dim", 350, 274, 12)] });
    set.isArranged = false;
    plan(set, { scene: litAbove });
    expect(set.held.get("a>b")!.bow!.side).toBe("right");
    set.isArranged = false;
    plan(set);
    expect(set.held.get("a>b")!.bow!.side).toBe("right");
  });

  it("moves no number when a pointed disc grows, and gives the line itself way", () => {
    const set = setOf([line("a", "b", 1), line("c", null, 2)]);
    const rest = plan(set);
    const before = [rest.numbers.map(({ box }) => box), rest.curves[0]!.path.a.x, rest.stubs[0]!.stub.from.x];
    const grown = plan(set, { discs: DISCS.map((d) => ({ ...d, r: d.r + 3 })), pointed: "a" });
    expect(grown.numbers.map(({ box }) => box)).toEqual(before[0]);
    expect(grown.curves[0]!.path.a.x).toBeGreaterThan(before[1] as number);
    expect(grown.stubs[0]!.stub.from.x).toBeGreaterThan(before[2] as number);
  });

  it("keeps a line's bow when the list changes round it", () => {
    const set = setOf([line("a", "b", 1)]);
    plan(set, { scene: sceneOf(DISCS.slice(0, 2), { dim: [disc("dim", 350, 274, 12)] }) });
    const { bow } = set.held.get("a>b")!;
    const next = setOf([line("c", null, 1), line("a", "b", 2)], { before: set });
    plan(next);
    expect(next.held.get("a>b")!.bow).toEqual(bow);
  });

  it("keeps everything where it stands when the same lines are handed over again", () => {
    const lines = [line("a", "b", 1), line("c", null, 2)];
    const set = setOf(lines);
    const again = lines.map((one) => ({ ...one }));
    expect(setOf(again, { before: set })).toBe(set);
    const chosen = setOf(again, { before: set, chosen: again[0]! });
    expect([chosen.chosen, chosen.stands, chosen.isArranged]).toEqual(["a>b", set.stands, set.isArranged]);
    expect(chosen.stands).toBe(set.stands);
    expect(setOf([line("a", "b", 2), line("c", null, 1)], { before: set })).not.toBe(set);
  });

  it("falls back to a number beside the disc when no angle is free", () => {
    const crowded = sceneOf([DISCS[0]!], { free: { minX: 150, maxX: 250, minY: 250, maxY: 350 }, names: [{ id: "n", isLit: true, box: { minX: 212, maxX: 250, minY: 250, maxY: 350 } }, { id: "m", isLit: true, box: { minX: 150, maxX: 250, minY: 250, maxY: 277 } }, { id: "o", isLit: true, box: { minX: 150, maxX: 250, minY: 323, maxY: 350 } }, { id: "p", isLit: true, box: { minX: 150, maxX: 168, minY: 250, maxY: 350 } }] });
    const { stubs, numbers } = plan(setOf([line("a", null, 1)]), { scene: crowded });
    expect(stubs).toEqual([]);
    expect(numbers).toHaveLength(1);
    expect((numbers[0]!.box.minY + numbers[0]!.box.maxY) / 2).toBeCloseTo(300);
  });
});

describe("a line's states", () => {
  const [first, second, weak] = [line("a", "b", 1), line("b", "c", 2), line("c", "a", null)];
  const looks = (set: LensLineSet, more: Parameters<typeof plan>[1] = {}) => Object.fromEntries(plan(set, more).curves.map(({ key, look }) => [key, look]));

  it("widens a chosen line, fills its number and rests the others", () => {
    const set = setOf([first, second, weak], { chosen: second });
    expect(looks(set)).toMatchObject({
      "b>c": { width: 3, headLength: 11, headHalf: 5.5, ink: 1, fill: 1 },
      "a>b": { width: 2, headLength: 9, headHalf: 4.5, ink: 0.66, fill: 0 },
      "c>a": { width: 1.25, ink: 0.66 },
    });
    expect(plan(set).curves.at(-1)!.key).toBe("b>c");
    expect(plan(set).numbers.at(-1)!.key).toBe("b>c");
    expect(looks(withChosenLine(set, weak))["c>a"]).toMatchObject({ width: 3, ink: 1 });
  });

  it("keeps a pointed concept's own lines full, under a chosen line", () => {
    const set = setOf([first, second]);
    expect(looks(set, { pointed: "a" })).toMatchObject({ "a>b": { ink: 1 }, "b>c": { ink: 0.66 } });
    expect(looks(withChosenLine(set, second), { pointed: "a" })).toMatchObject({ "a>b": { ink: 0.66 }, "b>c": { ink: 1 } });
  });

  it("widens the line under the pointer and nothing else, and wakes the map once", () => {
    let woken = 0;
    const set = setOf([first, second], { wake: () => { woken += 1; } });
    pointAtLine(set, "a>b");
    pointAtLine(set, "a>b");
    expect(woken).toBe(1);
    expect(looks(set)).toMatchObject({ "a>b": { width: 3, headLength: 9, ink: 1, fill: 0 }, "b>c": { width: 2, ink: 1 } });
  });

  it("takes 120 ms to change and shows the end at once under reduced motion", () => {
    const set = setOf([first, second]);
    plan(set, { now: 1000, reducedMotion: false });
    const later = withChosenLine(set, first);
    const width = (now: number, reducedMotion: boolean) => plan(later, { now, reducedMotion }).curves.find(({ key }) => key === "a>b")!.look.width;
    expect(width(2000, false)).toBe(2);
    expect(width(2060, false)).toBeGreaterThan(2);
    expect(width(2060, false)).toBeLessThan(3);
    expect(width(2120, false)).toBe(3);
    const still = withChosenLine(setOf([first, second]), first);
    expect(plan(still, { now: 1000 }).curves.at(-1)).toMatchObject({ look: { width: 3 }, alpha: 1 });
  });
});

describe("a press on the lines", () => {
  it("meets a line within seven px and the nearer of two", () => {
    const drawn = plan(setOf([line("a", "b", 1), line("b", "a", 2)]));
    const { path } = drawn.curves.find(({ key }) => key === "a>b")!;
    const quarter = { x: path.a.x * 0.5625 + path.c.x * 0.375 + path.b.x * 0.0625, y: path.a.y * 0.5625 + path.c.y * 0.375 + path.b.y * 0.0625 };
    expect(lineAt(drawn, { x: quarter.x, y: quarter.y - 6 }, 7)?.key).toBe("a>b");
    expect(lineAt(drawn, { x: quarter.x, y: quarter.y - 9 }, 7)).toBeNull();
  });

  it("answers for a number over 24 px, and over one pitch in a row", () => {
    const alone = plan(setOf([line("a", "b", 1)])).numbers[0]!;
    expect(alone.press.maxX - alone.press.minX).toBeCloseTo(24);
    const row = plan(setOf([line("a", null, 1), line("a", null, 2)])).numbers;
    const [one, two] = [1, 2].map((figure) => row.find((n) => n.figure === figure)!.press);
    expect(one!.maxX - one!.minX).toBeCloseTo(HALF * 2 + 4);
    expect(one!.maxY - one!.minY).toBeCloseTo(24);
    expect(two!.minX).toBeCloseTo(one!.maxX);
  });
});
