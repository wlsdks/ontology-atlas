import { describe, expect, it } from "vitest";

import { nextLensView, LENS_STEP_MS, type MapLensMark } from "./lens-view";
import type { LensDisc } from "./rank-tag";
import { paintLensMarks, planLensMarks, type LensName, type LensPaintTokens, type LensPlanInput } from "./paint-lens";

const TOKENS: LensPaintTokens = {
  warning: "#f4b731", halo: "#07080c", ground: "#0b0c12", name: "#c9cdd8",
  selection: "#e8ebf2", namePx: 11.5, nameGapPx: 6, nameHaloPx: 3, namePadPx: 3, countInk: 0.66, outlinePx: 1.5, tagRadiusPx: 4, fontFamily: "Inter",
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

  it("never lays a tag over another concept's name: with each side away from its name taken it takes a far corner, and with every place taken it stands on its own mark", () => {
    const marks: MapLensMark[] = [{ conceptId: "a", count: 14, rank: 1 }];
    const left = { nodeId: "l", minX: 150, maxX: 178, minY: 201, maxY: 206 };
    const up = { nodeId: "u", minX: 193, maxX: 207, minY: 170, maxY: 185 };
    const down = { nodeId: "d", minX: 193, maxX: 207, minY: 215, maxY: 225 };
    const over = { discs: [disc("a", 200, 200)], names: [nameRight("a", 200, 200)] };
    const corner = plan(marks, { ...over, occupied: { labels: [left, up, down], discs: [] } });
    expect([Math.sign(corner.ranks[0]!.x - 200), Math.sign(corner.ranks[0]!.y - 200)]).toEqual([-1, -1]);
    const crowded = plan(marks, { ...over, occupied: { labels: [left, up, down, { nodeId: "w", minX: 140, maxX: 192, minY: 150, maxY: 240 }], discs: [] } });
    expect(crowded.ranks.map((r) => [r.x, r.y])).toEqual([[200, 200]]);
    expect(crowded.counts.map((c) => c.text), "the count stays after the name").toEqual(["14"]);
  });

  it("keeps a tag off another rank's tag, off every other mark and dot, and off a name that runs between it and its own mark", () => {
    // Two ranked concepts one above the other, both named to the right: rank 1 takes its place first,
    // rank 2's place beside it would overlap it and above it is rank 1's mark, so it stands below.
    const pair = plan([{ conceptId: "b", count: 9, rank: 2 }, { conceptId: "a", count: 14, rank: 1 }], {
      discs: [disc("b", 200, 212), disc("a", 200, 200)], names: [nameRight("a", 200, 200), nameRight("b", 200, 212)],
      occupied: { labels: [], discs: [disc("a", 200, 200), disc("b", 200, 212)] },
    });
    expect(pair.ranks.map((r) => [r.id, Math.sign(Math.round(r.x - 200)), Math.sign(Math.round(r.y - (r.id === "a" ? 200 : 212)))])).toEqual([["a", -1, 0], ["b", 0, 1]]);
    // A dot where the tag would go sends it to the next place.
    const dotted = plan([{ conceptId: "a", count: 14, rank: 1 }], {
      discs: [disc("a", 200, 200)], names: [nameRight("a", 200, 200)], occupied: { labels: [], discs: [{ id: "e", x: 181, y: 200, r: 2 }] },
    });
    expect(Math.round(dotted.ranks[0]!.x), "above the mark").toBe(200);
    // A neighbour's name running under the mark toward the tag's place: the tag goes elsewhere.
    const between = plan([{ conceptId: "a", count: 14, rank: 1 }], {
      discs: [disc("a", 200, 200)], names: [nameRight("a", 200, 200)], occupied: { labels: [{ nodeId: "n", minX: 190, maxX: 196, minY: 196, maxY: 204 }], discs: [] },
    });
    expect(Math.round(between.ranks[0]!.x), "above the mark").toBe(200);
  });

  it("draws a tag for each of five ranks packed close at the whole map's zoom, no two overlapping", () => {
    // Five marks 7 px apart in a row, each named to the right over the next one's room, every side taken.
    const ids = ["a", "b", "c", "d", "e"];
    const marks: MapLensMark[] = ids.map((conceptId, i) => ({ conceptId, count: 10 - i, rank: (i + 1) as 1 | 2 | 3 | 4 | 5 }));
    const discs = ids.map((id, i) => ({ id, x: 300 + i * 7, y: 300, r: 3 }));
    const names = ids.map((id, i) => nameRight(id, 300 + i * 7, 300));
    const labels = [{ nodeId: "x", minX: 260, maxX: 360, minY: 270, maxY: 292 }, { nodeId: "y", minX: 260, maxX: 360, minY: 308, maxY: 330 }];
    const { ranks, tagBoxes } = plan(marks, { discs, names, occupied: { labels, discs } });
    expect(ranks.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    for (let i = 0; i < tagBoxes.length; i += 1) for (let j = i + 1; j < tagBoxes.length; j += 1) {
      const [p, q] = [tagBoxes[i]!, tagBoxes[j]!];
      expect(p.minX < q.maxX && p.maxX > q.minX && p.minY < q.maxY && p.maxY > q.minY, `ranks ${i + 1} and ${j + 1}`).toBe(false);
    }
  });

  it("rings the concept the lens selected as the map rings its selection, and not under chrome", () => {
    const marks: MapLensMark[] = [{ conceptId: "a", count: 14, rank: 1 }];
    const planned = plan(marks, { discs: [disc("a", 200, 200)], selection: { x: 200, y: 200, r: 9 } });
    expect(planned.ring).toEqual({ x: 200, y: 200, r: 9, alpha: 1 });
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? ((...args: unknown[]) => calls.push(`${key}(${args.join(",")})`)),
      set: (target, key: string, value) => {
        target[key] = value;
        if (key === "strokeStyle" || key === "lineWidth") calls.push(`${key}=${value}`);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    paintLensMarks(ctx, { counts: [], ranks: [], tagBoxes: [], ring: planned.ring }, TOKENS, measure);
    expect(calls.slice(1, 6)).toEqual([`strokeStyle=${TOKENS.selection}`, `lineWidth=${TOKENS.outlinePx}`, "beginPath()", `arc(200,200,9,0,${Math.PI * 2})`, "stroke()"]);
    expect(plan(marks, { discs: [disc("a", 200, 200)], selection: { x: 200, y: 200, r: 9 }, obstacles: [{ minX: 150, maxX: 250, minY: 150, maxY: 250 }] }).ring).toBeNull();
  });

  it("paints a rank as a square tag outlined in warning amber on the ground, never a filled badge, and nothing outside the free map or under chrome", () => {
    const marks: MapLensMark[] = [
      { conceptId: "a", count: 14, rank: 1 },
      { conceptId: "b", count: 9, rank: 2 },
      { conceptId: "c", count: 7, rank: 3 },
    ];
    const planned = plan(marks, {
      discs: [disc("a", 200, 200), disc("b", -4, 200), disc("c", 400, 500)],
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
    paintLensMarks(ctx, { counts: [mid], ranks: [], tagBoxes: [], ring: null }, TOKENS, measure);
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
    expect(plan([], { discs: [disc("a", 200, 200)] })).toEqual({ counts: [], ranks: [], tagBoxes: [], ring: null });
    expect(plan([{ conceptId: "a", count: 3, rank: 1 }], { ramp: 0, discs: [disc("a", 200, 200)] })).toEqual({ counts: [], ranks: [], tagBoxes: [], ring: null });
  });
});
