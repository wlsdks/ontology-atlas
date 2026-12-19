import { describe, expect, it } from "vitest";

import { nextLensView, LENS_STEP_MS, type MapLensMark } from "./lens-view";
import { paintLensMarks, planLensMarks, type LensDisc, type LensName, type LensPaintTokens, type LensPlanInput } from "./paint-lens";

const TOKENS: LensPaintTokens = {
  warning: "#f4b731", halo: "#07080c", ground: "#0b0c12", name: "#c9cdd8",
  namePx: 11.5, nameGapPx: 6, nameHaloPx: 3, namePadPx: 3, countInk: 0.66, outlinePx: 1.5, tagRadiusPx: 4, fontFamily: "Inter",
};
const FREE = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
/** Every character 6 px wide: enough to place a count against a name box. */
const measure = (text: string) => text.length * 6;

const disc = (id: string, x: number, y: number): LensDisc => ({ id, x, y, r: 6 });
/** A name to the right of its mark at (x, y), with room for its count from x + 70. */
const nameRight = (id: string, x: number, y: number): LensName => ({
  id, y, box: { minX: x + 12, maxX: x + 86, minY: y - 8, maxY: y + 8 }, font: "560 11.5px Inter", color: "#c9cdd8", ink: 1, halo: 3,
  tail: { x: x + 70, font: "510 11.5px Inter" },
});
/** A name to the left of its mark, its count ending where the name block ends by the mark. */
const nameLeft = (id: string, x: number, y: number): LensName => ({
  ...nameRight(id, x, y), box: { minX: x - 86, maxX: x - 12, minY: y - 8, maxY: y + 8 }, tail: { x: x - 30, font: "510 11.5px Inter" },
});
/** A name centred below its mark. */
const nameBelow = (id: string, x: number, y: number): LensName => ({
  ...nameRight(id, x, y), y: y + 20, box: { minX: x - 37, maxX: x + 37, minY: y + 12, maxY: y + 28 }, tail: { x: x + 20, font: "510 11.5px Inter" },
});

function plan(marks: MapLensMark[], over: Partial<LensPlanInput> = {}) {
  const view = nextLensView(null, marks, 0, false)!;
  return planLensMarks({ view, ramp: 1, now: 10_000, reducedMotion: false, names: [], discs: [], measure, free: FREE, tokens: TOKENS, ...over });
}

describe("the lens's marks on Flat", () => {
  it("draws a counted concept's count right after its name, in the room the name kept, whichever side the name takes", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: null },
      { conceptId: "b", count: 3, rank: null },
      { conceptId: "c", count: 7, rank: null },
    ];
    const { counts, ranks } = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", 600, 200), disc("c", 400, 500)],
      names: [nameRight("a", 200, 200), nameLeft("b", 600, 200), nameBelow("c", 400, 500)],
    });
    expect(ranks).toEqual([]);
    expect(counts.map((c) => [c.id, c.text, c.x, c.y, c.font])).toEqual([
      ["a", "14", 270, 200, "510 11.5px Inter"],
      ["b", "3", 570, 200, "510 11.5px Inter"],
      ["c", "7", 420, 520, "510 11.5px Inter"],
    ]);
    expect(counts.every((c) => c.alpha < 1), "a count is quieter than its name").toBe(true);
  });

  it("tags ranks 1 to 5 on the side of the mark away from the name, and keeps a ranked count when its name is not drawn", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: 1 },
      { conceptId: "b", count: 9, rank: 2 },
      { conceptId: "c", count: 7, rank: 3 },
      { conceptId: "d", count: 5, rank: 4 },
      { conceptId: "e", count: 2, rank: null },
    ];
    const { counts, ranks } = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", 600, 200), disc("c", 400, 500), disc("d", 700, 600), disc("e", 800, 500)],
      names: [nameRight("a", 200, 200), nameLeft("b", 600, 200), nameBelow("c", 400, 500)],
    });
    const side = (r: { x: number; y: number }, at: { x: number; y: number }) => [Math.sign(Math.round(r.x - at.x)), Math.sign(Math.round(r.y - at.y))];
    expect(ranks.map((r) => [r.id, r.rank])).toEqual([["a", 1], ["b", 2], ["c", 3], ["d", 4]]);
    expect(side(ranks[0]!, { x: 200, y: 200 }), "name right: tag left").toEqual([-1, 0]);
    expect(side(ranks[1]!, { x: 600, y: 200 }), "name left: tag right").toEqual([1, 0]);
    expect(side(ranks[2]!, { x: 400, y: 500 }), "name below: tag above").toEqual([0, -1]);
    expect(side(ranks[3]!, { x: 700, y: 600 }), "no name: tag before the mark").toEqual([-1, 0]);
    // "e" is unranked and nameless at this zoom: its count waits for its name; ranked "d" keeps its count after its mark.
    expect(counts.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
    expect(counts[3]!.x).toBeGreaterThan(700);
  });

  it("moves a rank tag across from its name, never onto the name's side, when another name stands where it would go", () => {
    const marks: MapLensMark[] = [{ conceptId: "a", count: 14, rank: 1 }];
    const opposite = { nodeId: "b", minX: 150, maxX: 190, minY: 192, maxY: 208 };
    const { ranks } = plan(marks, {
      discs: [disc("a", 200, 200)], names: [nameRight("a", 200, 200)],
      occupied: { labels: [opposite], discs: [] },
    });
    expect([Math.round(ranks[0]!.x), Math.sign(Math.round(ranks[0]!.y - 200))]).toEqual([200, -1]);
  });

  it("paints a rank as a square tag outlined in warning amber on the ground, never a filled badge, and nothing outside the free map or under chrome", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: 1 },
      { conceptId: "b", count: 9, rank: 2 },
      { conceptId: "c", count: 7, rank: 3 },
    ];
    const planned = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", 4, 200), disc("c", 400, 500)],
      obstacles: [{ minX: 350, maxX: 450, minY: 450, maxY: 550 }],
    });
    expect(planned.ranks.map((r) => r.id)).toEqual(["a"]);
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? ((...args: unknown[]) => calls.push(`${key}(${args.join(",")})`)),
      set: (target, key: string, value) => {
        target[key] = value;
        if (key === "fillStyle") calls.push(`fillStyle=${value}`);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    paintLensMarks(ctx, planned, TOKENS, measure);
    const tag = calls.findIndex((c) => c.startsWith("roundRect("));
    expect(calls[tag]).toBe(`roundRect(${planned.ranks[0]!.x - planned.ranks[0]!.half},${200 - planned.ranks[0]!.half},${planned.ranks[0]!.half * 2},${planned.ranks[0]!.half * 2},4)`);
    const fill = calls.indexOf("fill()", tag);
    expect(calls.slice(tag, fill).filter((c) => c.startsWith("fillStyle=")).at(-1), "the tag's inside is the ground").toBe(`fillStyle=${TOKENS.ground}`);
    expect(calls.slice(fill)).toContain("stroke()");
    expect(calls.slice(fill)).toContain(`fillStyle=${TOKENS.warning}`);
    expect(calls.slice(fill)).toContain(`fillText(1,${planned.ranks[0]!.x},200)`);
  });

  it("steps a changed count down once: the old figure leaves downward as the new arrives from above", () => {
    const marks: MapLensMark[] = [{ conceptId: "a", count: 10, rank: 1, stepFrom: 14 }];
    const view = nextLensView(null, marks, 0, false)!;
    const input = { view, ramp: 1, reducedMotion: false, names: [nameRight("a", 200, 200)], discs: [disc("a", 200, 200)], measure, free: FREE, tokens: TOKENS };
    const mid = planLensMarks({ ...input, now: LENS_STEP_MS / 2 }).counts[0]!;
    expect([mid.from, mid.text, mid.x]).toEqual(["14", "10", 270]);
    expect(mid.share).toBeGreaterThan(0);
    expect(mid.share).toBeLessThan(1);
    const fills: { text: string; y: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (key === "fillText" ? (text: string, _x: number, y: number) => fills.push({ text, y }) : () => undefined),
      set: (target, key: string, value) => ((target[key] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    paintLensMarks(ctx, { counts: [mid], ranks: [] }, TOKENS, measure);
    // Tabular figures draw one digit per cell.
    expect(fills.filter((f) => f.text === "4")[0]!.y).toBeGreaterThan(200);
    expect(fills.filter((f) => f.text === "0")[0]!.y).toBeLessThan(200);
    const done = planLensMarks({ ...input, now: LENS_STEP_MS }).counts[0]!;
    expect([done.from, done.text, done.share]).toEqual([null, "10", 1]);
  });

  it("under reduced motion a changed count shows its new figure on the first frame", () => {
    const view = nextLensView(null, [{ conceptId: "a", count: 10, rank: 1, stepFrom: 14 }], 0, true)!;
    const counts = planLensMarks({ view, ramp: 1, now: 0, reducedMotion: true, names: [nameRight("a", 200, 200)], discs: [disc("a", 200, 200)], measure, free: FREE, tokens: TOKENS }).counts;
    expect(counts.map((c) => [c.from, c.text])).toEqual([[null, "10"]]);
  });

  it("plans nothing while the lens is closed or counts nothing", () => {
    expect(plan([], { discs: [disc("a", 200, 200)] })).toEqual({ counts: [], ranks: [] });
    expect(plan([{ conceptId: "a", count: 3, rank: 1 }], { ramp: 0, discs: [disc("a", 200, 200)] })).toEqual({ counts: [], ranks: [] });
  });
});
