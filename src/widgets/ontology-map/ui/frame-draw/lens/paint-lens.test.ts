import { describe, expect, it } from "vitest";

import { nextLensView, LENS_STEP_MS, type MapLensMark } from "./lens-view";
import { paintLensMarks, planLensMarks, type LensDisc, type LensName, type LensPaintTokens, type LensPlanInput } from "./paint-lens";

const TOKENS: LensPaintTokens = {
  warning: "#f4b731", halo: "#07080c", ground: "#0b0c12", name: "#c9cdd8",
  namePx: 11.5, nameGapPx: 6, nameHaloPx: 3, fontFamily: "Inter",
};
const FREE = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
/** Every character 6 px wide: enough to place a count against a name box. */
const measure = (text: string) => text.length * 6;

const disc = (id: string, x: number, y: number): LensDisc => ({ id, x, y, r: 6 });
const nameRight = (id: string, x: number, y: number): LensName => ({
  id, y, box: { minX: x + 12, maxX: x + 80, minY: y - 8, maxY: y + 8 }, font: "560 11.5px Inter", color: "#c9cdd8", ink: 1, halo: 3,
});
const nameLeft = (id: string, x: number, y: number): LensName => ({
  ...nameRight(id, x, y), box: { minX: x - 80, maxX: x - 12, minY: y - 8, maxY: y + 8 },
});

function plan(marks: MapLensMark[], over: Partial<LensPlanInput> = {}) {
  const view = nextLensView(null, marks, 0, false)!;
  return planLensMarks({ view, ramp: 1, now: 10_000, reducedMotion: false, names: [], discs: [], measure, free: FREE, tokens: TOKENS, ...over });
}

describe("the lens's marks on Flat", () => {
  it("draws a counted concept's count after its name, on the side away from its mark", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: null },
      { conceptId: "b", count: 3, rank: null },
    ];
    const { counts, ranks } = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", 600, 200)],
      names: [nameRight("a", 200, 200), nameLeft("b", 600, 200)],
    });
    expect(ranks).toEqual([]);
    expect(counts.map((c) => [c.id, c.text, c.align, c.x])).toEqual([
      ["a", "14", "left", 200 + 80 + TOKENS.nameGapPx],
      ["b", "3", "right", 600 - 80 - TOKENS.nameGapPx],
    ]);
  });

  it("marks ranks 1 to 5 beside the mark on the side its name leaves free, and keeps a ranked count when its name is not drawn", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: 1 },
      { conceptId: "b", count: 9, rank: 2 },
      { conceptId: "c", count: 7, rank: 3 },
      { conceptId: "d", count: 2, rank: null },
    ];
    const { counts, ranks } = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", 600, 200), disc("c", 400, 500), disc("d", 800, 500)],
      names: [nameRight("a", 200, 200), nameLeft("b", 600, 200)],
    });
    expect(ranks.map((r) => [r.id, r.rank, Math.sign(r.x - (r.id === "a" ? 200 : r.id === "b" ? 600 : 400))])).toEqual([
      ["a", 1, -1],
      ["b", 2, 1],
      ["c", 3, -1],
    ]);
    // "d" is unranked and nameless at this zoom: its count waits for its name.
    expect(counts.map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("paints ranks in warning amber with their figure, and nothing outside the free map or under chrome", () => {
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
    paintLensMarks(ctx, planned, TOKENS);
    const arc = calls.findIndex((c) => c.startsWith("arc("));
    expect(calls.slice(0, arc).filter((c) => c.startsWith("fillStyle=")).at(-1)).toBe(`fillStyle=${TOKENS.warning}`);
    expect(calls.slice(arc)).toContain(`fillText(1,${planned.ranks[0]!.x},200)`);
  });

  it("steps a changed count down once: the old figure leaves downward as the new arrives from above", () => {
    const marks: MapLensMark[] = [{ conceptId: "a", count: 10, rank: 1, stepFrom: 14 }];
    const view = nextLensView(null, marks, 0, false)!;
    const input = { view, ramp: 1, reducedMotion: false, names: [nameRight("a", 200, 200)], discs: [disc("a", 200, 200)], measure, free: FREE, tokens: TOKENS };
    const mid = planLensMarks({ ...input, now: LENS_STEP_MS / 2 }).counts[0]!;
    expect([mid.from, mid.text]).toEqual(["14", "10"]);
    expect(mid.share).toBeGreaterThan(0);
    expect(mid.share).toBeLessThan(1);
    const fills: { text: string; y: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (key === "fillText" ? (text: string, _x: number, y: number) => fills.push({ text, y }) : () => undefined),
      set: (target, key: string, value) => ((target[key] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    paintLensMarks(ctx, { counts: [mid], ranks: [] }, TOKENS);
    expect(fills.find((f) => f.text === "14")!.y).toBeGreaterThan(200);
    expect(fills.find((f) => f.text === "10")!.y).toBeLessThan(200);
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
