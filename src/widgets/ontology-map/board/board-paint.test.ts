import { mapModelOf } from "../../../../tests/helpers/map-model";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layOutHexBoard } from "../../../../tests/helpers/view-layouts";
import { hexGutter } from "../model/board/face/hex-bands";
import { HEX_TYPE, type HexTextRole } from "../model/board/face/hex-tile-text";
import type { HexBoardLayout } from "../model/board/hex-board-shapes";
import { SQRT3 } from "../model/board/hex-grid";
import type { TileTrust } from "../model/board/trust-board";
import type { HexDrawRoute, HexDrawState } from "../render/hex-board";
import type { HexBoardTokens } from "../tokens/read-hex-board-tokens";
import { drawBoard } from "./board-paint";
import { drawPlate, TileRects } from "./board-plates";
import { buildBoardScene } from "./board-scene";
import type { PaintedFace } from "./board-geometry";
import { declaredDependents } from "./relief-metric";
import { RELIEF_PITCH_MAX, RELIEF_PITCH_REST } from "./relief-projection";
import { cssOf, rgbOf, solid } from "./board-tones";
import { hexMarks, hexRestCamera } from "../morph/hex-marks";

interface Call {
  op: string;
  args: unknown[];
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  shadowBlur: number;
  lineWidth: number;
}

const PATTERN = { hatch: true };

function recorder() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = { globalAlpha: 1, shadowBlur: 0, lineWidth: 1, fillStyle: "", strokeStyle: "" };
  const stack: Record<string, unknown>[] = [];
  const gradient = { addColorStop: () => {} };
  const special: Record<string, (...args: unknown[]) => unknown> = {
    measureText: (t) => ({ width: [...String(t)].length * 6.5 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => PATTERN,
    save: () => stack.push({ ...props }),
    restore: () => Object.assign(props, stack.pop()),
  };
  const ctx = new Proxy(props, {
    get: (t, key: string) => {
      if (key in special || !(key in t)) {
        return (...args: unknown[]) => {
          calls.push({
            op: key,
            args,
            fillStyle: t.fillStyle,
            strokeStyle: t.strokeStyle,
            globalAlpha: t.globalAlpha as number,
            shadowBlur: t.shadowBlur as number,
            lineWidth: t.lineWidth as number,
          });
          return special[key]?.(...args);
        };
      }
      return t[key];
    },
    set: (t, key: string, value) => {
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const T: HexBoardTokens = {
  face: "#1a1a21",
  faceHover: "#25252e",
  faceChanged: "#3a2e16",
  faceChangedHover: "#47391c",
  faceDomain: ["#20213a", "#16172a"],
  faceSelected: ["#2a2c55", "#1b1c36"],
  riser: "#060608",
  rim: "#74768a",
  rimDomain: "#7c80d8",
  rimSelected: "#a5abff",
  rimUnknown: "#7a7b88",
  hatch: "#2a2a33",
  bevel: ["rgba(255,255,255,0.16)", "rgba(0,0,0,0.25)"],
  plate: "rgba(94,106,210,0.06)",
  plateFocus: "rgba(94,106,210,0.12)",
  plateStroke: "rgba(136,144,224,0.22)",
  moat: "rgba(255,255,255,0.022)",
  glow: "rgba(94,106,210,0.08)",
  accent: "#9aa0f0",
  inkMeta: "#a3a6ae",
  dimAlpha: 0.3,
  dimFarAlpha: 0.16,
  stale: "#f4b731",
  staleInk: "rgba(239,200,150,0.95)",
  usedBy: "rgba(200,210,255,0.66)",
  indigo: "#5e6ad2",
  indigoBright: "#8890e0",
  ink: "#d0d6e0",
  inkHi: "#f7f8f8",
  inkDim: "#82828a",
  canvas: "#08090a",
  ground: "#0a0a0d",
};

function measure(text: string, role: HexTextRole): number {
  return [...text].length * (role === "mono" ? 0.61 : 0.56) * HEX_TYPE[role === "capabilityStrong" ? "capability" : role];
}

function board(): HexBoardLayout {
  const nodes: MapConcept[] = [{ id: "p", label: "Atlas", kind: "project" }];
  const edges: MapRelation[] = [];
  for (const d of ["a", "b", "c"]) {
    nodes.push({ id: d, label: `Domain ${d}`, kind: "domain" });
    edges.push({ source: "p", target: d, relationType: "contains" });
    for (let i = 0; i < 4; i += 1) {
      nodes.push({ id: `${d}${i}`, label: `Cap ${d}${i}`, kind: "capability" });
      edges.push({ source: d, target: `${d}${i}`, relationType: "contains" });
    }
  }
  return layOutHexBoard(nodes, edges, { aspect: 1.6 }).layout;
}

const layout = board();
const R = 60;

function stateFor(over: Partial<HexDrawState> = {}): HexDrawState {
  return {
    width: 1512,
    height: 982,
    R,
    ox: 756,
    oy: 491,
    band: "names",
    selectedId: null,
    hoverId: null,
    focusId: null,
    lit: null,
    staleOnly: false,
    focusRegion: null,
    dimT: 0,
    trust: new Map(layout.capabilities.map((c) => [c.id, "matches" as TileTrust])),
    checkFirst: new Map(),
    staleFiles: new Map(),
    staleByDomain: null,
    domainMeta: new Map(),
    projectMeta: null,
    plateFacts: new Map(),
    routes: [],
    arrivalMs: null,
    reducedMotion: false,
    sweep: null,
    measure,
    ...over,
  };
}

function paint(over: Partial<HexDrawState> = {}, { on = layout, pitch = 0 } = {}) {
  const { ctx, calls } = recorder();
  const out = drawBoard(ctx, on, stateFor(over), T, buildBoardScene(on, null), { pitch, pivotY: 0 });
  return { ...out, calls };
}

function route(sourceId: string, targetId: string, role: HexDrawRoute["role"], extra: Partial<HexDrawRoute> = {}): HexDrawRoute {
  const s = layout.byId.get(sourceId)!;
  const t = layout.byId.get(targetId)!;
  return { points: [{ x: s.x, y: s.y }, { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 + 1 }, { x: t.x, y: t.y - 1 }], sourceId, targetId, role, ...extra };
}

const RI = R - hexGutter(R);
const caps = layout.capabilities;
const lastTileFill = (calls: Call[]) => calls.findLastIndex((c) => c.op === "fill" && c.shadowBlur === 0 && typeof c.fillStyle === "string" && c.fillStyle.startsWith("rgb("));

describe("drawBoard at pitch 0", () => {
  it("draws every tile face on the vertices of the flat hexagon", () => {
    const { calls } = paint();
    const path = calls.filter((c) => c.op === "moveTo" || c.op === "lineTo").map((c) => c.args as [number, number]);
    for (const t of layout.tiles) {
      const X = 756 + t.x * R;
      const Y = 491 + t.y * R;
      const want = [0, 1, 2, 3, 4, 5].map((i) => [X + RI * Math.cos((i * Math.PI) / 3), Y + RI * Math.sin((i * Math.PI) / 3)]);
      const hit = path.some((_, k) => want.every(([x, y], i) => Math.abs(path[k + i]![0] - x!) < 1e-9 && Math.abs(path[k + i]![1] - y!) < 1e-9));
      expect(hit, t.id).toBe(true);
    }
  });

  it("draws no route at rest, though the frame is handed some", () => {
    const routes = [route(caps[0]!.id, caps[5]!.id, "need"), route(caps[1]!.id, caps[5]!.id, "need-inside"), route(caps[6]!.id, caps[0]!.id, "use")];
    const routeInk = (over: Partial<HexDrawState>) =>
      paint({ routes, ...over }).calls.filter((c) => c.op === "stroke" && (c.strokeStyle === T.accent || c.strokeStyle === T.usedBy) && c.globalAlpha > 0);
    expect(routeInk({})).toHaveLength(0);
    expect(routeInk({ selectedId: caps[0]!.id, dimT: 1 }).length, "the same routes once their concept is selected").toBeGreaterThanOrEqual(routes.length);
  });

  it("rims changed tiles in amber, the numbered ones fully, and numbers them over the tiles", () => {
    const trust = new Map(caps.map((c, i) => [c.id, (i < 3 ? "changed" : "matches") as TileTrust]));
    const { calls, stats } = paint({ trust, checkFirst: new Map([[caps[0]!.id, 1]]) });
    const amberRims = calls.filter((c) => c.op === "stroke" && c.strokeStyle === cssOf(rgbOf(T.stale)));
    expect(amberRims.map((c) => [c.lineWidth, c.globalAlpha]).sort()).toEqual([[1.2, 0.4], [1.2, 0.4], [2.2, 1]]);
    expect(stats.checkFirst).toBe(1);
    const badge = calls.findIndex((c) => c.op === "fill" && c.fillStyle === T.stale);
    expect(badge).toBeGreaterThan(lastTileFill(calls));
    expect(calls.find((c, i) => i > badge && c.op === "fillText")?.args[0]).toBe("1");
  });

  it("starts a focus route with a dot and ends it with a notch, both over the tiles, its stroke under them", () => {
    const { calls } = paint({ selectedId: caps[0]!.id, lit: new Set([caps[0]!.id, caps[5]!.id]), dimT: 1, routes: [route(caps[0]!.id, caps[5]!.id, "need")] });
    const arc = calls.findIndex((c) => c.op === "arc");
    expect(calls[arc]!.args[2]).toBeCloseTo(1.7 + 1.2, 9);
    const notchFill = calls.findIndex((c, i) => i > arc && c.op === "fill" && c.fillStyle === T.accent);
    const stroke = calls.findIndex((c) => c.op === "stroke" && c.strokeStyle === T.accent);
    const tiles = lastTileFill(calls);
    expect(stroke).toBeLessThan(tiles);
    expect(arc).toBeGreaterThan(tiles);
    expect(notchFill).toBeGreaterThan(arc);
  });

  it("lays stale-only and hover halos under the tiles", () => {
    const trust = new Map(caps.map((c, i) => [c.id, (i % 2 ? "changed" : "matches") as TileTrust]));
    const { calls } = paint({ staleOnly: true, dimT: 1, lit: new Set(caps.filter((_, i) => i % 2).map((c) => c.id)), trust, hoverId: caps[0]!.id });
    const staleHalos = calls.filter((c) => c.op === "fill" && c.shadowBlur === 16);
    expect(staleHalos).toHaveLength(caps.filter((_, i) => i % 2).length);
    expect(staleHalos[0]!.globalAlpha).toBeCloseTo(0.22, 9);
    const hover = calls.filter((c) => c.op === "fill" && c.shadowBlur === 14);
    expect(hover).toHaveLength(1);
    expect(hover[0]!.globalAlpha).toBeCloseTo(0.35, 9);
    expect(calls.findLastIndex((c) => c.shadowBlur === 16)).toBeLessThan(lastTileFill(calls));
  });

  it("sweeps one gradient across the stale tiles only while the sweep runs", () => {
    const trust = new Map(caps.map((c) => [c.id, "changed" as TileTrust]));
    const gradients = (sweep: number | null) => paint({ staleOnly: true, trust, sweep }).calls.filter((c) => c.op === "createLinearGradient" || c.op === "createRadialGradient").length;
    expect(gradients(0.4)).toBe(2);
    expect(gradients(null)).toBe(1);
    expect(paint({ staleOnly: true, trust, sweep: 0.4 }).calls.some((c) => c.op === "clip")).toBe(true);
  });

  it("writes the moved file under a stale name in stale-only mode, in the stale ink", () => {
    const trust = new Map(caps.map((c) => [c.id, "changed" as TileTrust]));
    const { calls } = paint({ R: 80, staleOnly: true, trust, staleFiles: new Map([[caps[0]!.id, "graph.mjs"]]) });
    const file = calls.find((c) => c.op === "fillText" && c.args[0] === "graph.mjs");
    expect(file?.fillStyle).toBe(T.staleInk);
  });

  it("scales a tile up as it arrives", () => {
    const { calls } = paint({ arrivalMs: 110 });
    const p = layout.project!;
    const X = 756 + p.x * R;
    const firstX = calls.filter((c) => c.op === "moveTo").map((c) => (c.args[0] as number) - X);
    const scaled = firstX.find((dx) => dx > RI * 0.94 - 1e-9 && dx < RI - 1e-6);
    expect(scaled).toBeDefined();
  });

  it("names every domain and the project, outside the tile where its own face has no room", () => {
    const renamed = (name: string) => {
      const tiles = layout.tiles.map((t) => (t.kind === "capability" ? t : { ...t, name }));
      return { ...layout, tiles, byId: new Map(tiles.map((t) => [t.id, t])), domains: tiles.filter((t) => t.kind === "domain"), project: tiles.find((t) => t.kind === "project")! };
    };
    const ids = [...layout.domains.map((d) => d.id), layout.project!.id].sort();
    for (const pitch of [0, RELIEF_PITCH_REST]) {
      for (const at of [36, 47, 60]) {
        const long = paint({ band: "tiles", R: at }, { on: renamed("What the map holds, and its many written rules"), pitch });
        expect([...long.plateBoxes, ...long.textBoxes].map((b) => b.id).sort(), `long at R=${at}, pitch ${pitch}`).toEqual(ids);
        const short = paint({ band: "tiles", R: at }, { on: renamed("Map"), pitch });
        expect(short.plateBoxes, `short at R=${at}, pitch ${pitch}`).toEqual([]);
        expect(short.textBoxes.map((b) => b.id).sort()).toEqual(ids);
      }
    }
  });

  it("places far-band nameplates clear of every tile and of each other", () => {
    const { plateBoxes, stats } = paint({ band: "regions", R: 20, ox: 756, oy: 491 });
    expect(stats.plates).toBe(layout.regions.length + 1);
    const ri = 20 - hexGutter(20);
    const fapo = (ri * SQRT3) / 2;
    for (const p of plateBoxes) {
      for (const t of layout.tiles) {
        const x = 756 + t.x * 20;
        const y = 491 + t.y * 20;
        const clear = x + ri <= p.x || x - ri >= p.x + p.w || y + fapo <= p.y || y - fapo >= p.y + p.h;
        expect(clear, `${p.id} over ${t.id}`).toBe(true);
      }
    }
  });

  it("writes only a plate's review part in amber, and the project in the ink a domain has", () => {
    const facts = new Map(layout.regions.map((r) => [r.domainId, { capabilities: "4", toReview: "2" }]));
    const { calls } = paint({ band: "regions", R: 20, plateFacts: facts });
    const inkOf = (text: string) => new Set(calls.filter((c) => c.op === "fillText" && c.args[0] === text).map((c) => c.fillStyle));
    expect(inkOf("2/4"), "to review, of its capabilities: Flat counts every concept there").toEqual(new Set([T.staleInk]));
    const calm = paint({ band: "regions", R: 20, plateFacts: new Map(layout.regions.map((r) => [r.domainId, { capabilities: "4", toReview: null }])) });
    expect(new Set(calm.calls.filter((c) => c.op === "fillText" && c.args[0] === "4").map((c) => c.fillStyle))).toEqual(new Set([T.ink]));
    expect(inkOf("Atlas"), "the project's name").toEqual(inkOf("Domain a"));
    const names = paint().calls.filter((c) => c.op === "fillText" && (c.args[0] === "Atlas" || c.args[0] === "Domain a"));
    expect(new Set(names.map((c) => c.fillStyle)), "on their tiles too").toEqual(new Set([T.inkHi]));
  });

  it("stands a region's plate above it while any place above is free, however near one below is", () => {
    const tiles = new TileRects();
    tiles.add({ x0: 0, y0: 70, x1: 400, y1: 100 });
    const plates: { y: number; h: number }[] = [];
    drawPlate(recorder().ctx, T, { id: "a", name: "Domain a", parts: [], cx: 200, top: 100, bottom: 180, alpha: 1 }, tiles, plates as never, "#fff");
    expect(plates[0]!.y + plates[0]!.h).toBeLessThanOrEqual(70);
  });

  it("rings a used-by tile at 0.8 of the dim", () => {
    const { calls } = paint({ selectedId: caps[5]!.id, lit: new Set([caps[0]!.id, caps[5]!.id]), dimT: 0.5, routes: [route(caps[0]!.id, caps[5]!.id, "use")] });
    const ring = calls.filter((c) => c.op === "stroke" && c.strokeStyle === T.usedBy && c.lineWidth === 1.4);
    expect(ring).toHaveLength(1);
    expect(ring[0]!.globalAlpha).toBeCloseTo(0.4, 9);
  });

  it("makes one gradient per frame at rest, the ground glow", () => {
    const { calls } = paint({ band: "tiles", R: 36 });
    expect(calls.filter((c) => c.op === "createLinearGradient" || c.op === "createRadialGradient")).toHaveLength(1);
  });

  it("names what a choice lights below the names zoom, and no other tile", () => {
    const chosen = caps[0]!;
    const lit = new Set([chosen.id, caps[1]!.id]);
    const drawn = (over: Partial<HexDrawState>) => new Set(paint({ band: "tiles", R: 43, lit, ...over }).textBoxes.map((box) => box.id));
    const titles = new Set(layout.tiles.filter((t) => t.kind !== "capability").map((t) => t.id));
    expect(drawn({ selectedId: chosen.id })).toEqual(new Set([...titles, ...lit]));
    expect(drawn({ selectedId: null }), "the project and each region are told by name at rest").toEqual(titles);
  });

  it("reads the minified token forms the static build ships", () => {
    const ground = [10, 10, 13] as const;
    expect(cssOf(solid("#8890e038", ground))).toBe(cssOf(solid("rgba(136, 144, 224, 0.22)", ground)));
    expect(cssOf(solid("#fff", ground))).toBe("rgb(255, 255, 255)");
    expect(cssOf(solid("rgb(136 144 224 / 22%)", ground))).toBe(cssOf(solid("rgba(136, 144, 224, 0.22)", ground)));
    expect(() => solid("oklch(0.5 0.1 270)", ground)).toThrow();
  });

  it("rings a hovered tile in the slab band", () => {
    const { calls } = paint({ band: "regions", R: 10, hoverId: caps[2]!.id });
    expect(calls.filter((c) => c.op === "stroke" && c.strokeStyle === T.indigoBright && c.lineWidth === 2)).toHaveLength(1);
  });

  it("lays the selection halo under every tile at pitch 0", () => {
    const { calls } = paint({ selectedId: caps[0]!.id });
    const halo = calls.findIndex((c) => c.op === "fill" && c.shadowBlur === 20);
    const firstFace = calls.findIndex((c) => c.op === "fill" && c.fillStyle === T.riser);
    expect(halo).toBeGreaterThan(-1);
    expect(halo).toBeLessThan(firstFace);
  });
});

describe("drawBoard and unknown evidence", () => {
  afterEach(() => vi.restoreAllMocks());
  const hatchable = () => {
    const tile = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(tile as unknown as CanvasRenderingContext2D);
  };
  const hatchedFills = (calls: Call[]) => calls.filter((c) => c.op === "fill" && c.fillStyle === PATTERN).length;
  const dashedRims = (calls: Call[]) => calls.filter((c) => c.op === "setLineDash" && (c.args[0] as number[]).length > 0).length;

  it("hatches and dashes every capability when nothing was compared, and numbers none", () => {
    hatchable();
    const { calls, stats } = paint({ trust: new Map() });
    expect(hatchedFills(calls)).toBe(caps.length);
    expect(dashedRims(calls)).toBe(caps.length);
    expect(stats.checkFirst).toBe(0);
    expect(calls.filter((c) => c.strokeStyle === T.stale)).toHaveLength(0);
  });

  it("hatches and dashes the one capability that was not compared", () => {
    hatchable();
    const trust = new Map(caps.map((c, i) => [c.id, (i === 0 ? "unchecked" : "matches") as TileTrust]));
    const { calls } = paint({ trust });
    expect(hatchedFills(calls)).toBe(1);
    expect(dashedRims(calls)).toBe(1);
  });
});

describe("drawBoard in relief", () => {
  const nodes: MapConcept[] = layout.tiles.map((t) => ({ id: t.id, label: t.name, kind: t.kind }));
  const edges: MapRelation[] = [
    ...layout.tiles.filter((t) => t.domainId && t.kind === "capability").map((t) => ({ source: t.domainId!, target: t.id, relationType: "contains" })),
    { source: "b0", target: "a0", relationType: "depends_on" },
    { source: "c0", target: "a0", relationType: "dependencies" },
  ];
  const scene = buildBoardScene(layout, declaredDependents(mapModelOf(nodes, edges)));

  it("draws the same calls at pitch 0 with heights as without them", () => {
    const flat = recorder();
    drawBoard(flat.ctx, layout, stateFor(), T, buildBoardScene(layout, null), { pitch: 0, pivotY: 491 });
    const withHeights = recorder();
    drawBoard(withHeights.ctx, layout, stateFor(), T, scene, { pitch: 0, pivotY: 491 });
    expect(withHeights.calls.map((c) => [c.op, c.args])).toEqual(flat.calls.map((c) => [c.op, c.args]));
  });

  it("prints each capability's count on its face and records faces back to front", () => {
    const { ctx, calls } = recorder();
    const record: PaintedFace[] = [];
    const { stats } = drawBoard(ctx, layout, stateFor(), T, scene, { pitch: RELIEF_PITCH_REST, pivotY: 491, record });
    const texts = calls.filter((c) => c.op === "fillText").map((c) => c.args[0]);
    expect(texts).toContain("2");
    expect(stats.numbers).toBeGreaterThanOrEqual(caps.length);
    const ys = record.map((f) => layout.byId.get(f.id)!.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(record.find((f) => f.id === "a0")!.walls).toHaveLength(3);
  });

  const distanceTo = ([ax, ay]: [number, number], [bx, by]: [number, number], x: number, y: number) => {
    const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(ax + along * (bx - ax) - x, ay + along * (by - ay) - y);
  };

  it("covers no count with an order number, its own or another tile's, at every size and every pair of heights", () => {
    const ladder = [0, 1, 3, 9, 24];
    const shape = caps[0]!;
    const DIGITS_PX = { width: 6.16, height: 8 };
    const bad: string[] = [];
    for (const behind of ladder)
      for (const before of ladder)
        for (const beside of ladder) {
          const cell = (id: string, x: number, y: number) => ({ ...shape, id, x, y, name: id });
          const tiles = [cell("behind", 0, 0), cell("before", 0, SQRT3), cell("left", -1.5, SQRT3 / 2), cell("lower-left", -1.5, 1.5 * SQRT3)];
          const on = { ...layout, tiles, capabilities: tiles, project: null, regions: [], byId: new Map(tiles.map((t) => [t.id, t])) } as HexBoardLayout;
          const capability = new Map([["behind", behind], ["before", before], ["left", beside], ["lower-left", beside]]);
          const scene = buildBoardScene(on, { capability, region: new Map(), capabilityMax: 24, regionMax: 0 });
          for (let at = 14; at <= 96; at += 2)
            for (const pitch of [RELIEF_PITCH_REST, RELIEF_PITCH_MAX]) {
              const { ctx, calls } = recorder();
              const record: PaintedFace[] = [];
              drawBoard(ctx, on, stateFor({ R: at, band: at < 28 ? "regions" : "tiles", checkFirst: new Map([["behind", 1], ["before", 2]]) }), T, scene, { pitch, pivotY: 491, record });
              const discs = calls.filter((call) => call.op === "arc").filter((_, index) => index % 2 === 0).map((call) => call.args as number[]);
              expect(discs).toHaveLength(2);
              const ranks = calls.filter((call) => call.op === "fillText").slice(-2);
              for (const call of calls) {
                if (call.op !== "fillText" || ranks.includes(call)) continue;
                const [text, x, y] = call.args as [string, number, number];
                const half = (text.length * DIGITS_PX.width) / 2;
                for (const [dx, dy, reach] of discs as [number, number, number][]) {
                  const nearX = Math.max(x - half, Math.min(dx, x + half));
                  const nearY = Math.max(y - DIGITS_PX.height, Math.min(dy, y));
                  if (Math.hypot(nearX - dx, nearY - dy) < reach - 1e-6) bad.push(`R=${at} pitch=${pitch} ${behind}/${before}/${beside}: ${text}`);
                }
              }
              if (at >= 20) expect(calls.filter((call) => call.op === "fillText" && !ranks.includes(call)), `R=${at}`).toHaveLength(4);
              for (const [index, id] of ["behind", "before"].entries()) {
                const [dx, dy, reach] = discs[index]! as [number, number, number];
                const top = record.find((each) => each.id === id)!.top;
                expect(Math.min(...top.map((from, side) => distanceTo(from, top[(side + 1) % 6]!, dx, dy))), `R=${at} ${id} touches its tile`).toBeLessThan(reach);
              }
            }
        }
    expect(bad).toEqual([]);
  });

  it("fades the numbers in with the light", () => {
    const { ctx, calls } = recorder();
    drawBoard(ctx, layout, stateFor(), T, scene, { pitch: RELIEF_PITCH_REST * 0.2, pivotY: 491 });
    const number = calls.find((c) => c.op === "fillText" && c.args[0] === "2")!;
    expect(number.globalAlpha).toBeCloseTo(0.3, 6);
  });
});

describe("the morph's hex marks", () => {
  // The travel knows no trust, so a capability travels on the face a matching tile rests on.
  it("fills every capability with the resting face colour, never a fragment of it", () => {
    const layout = board();
    const marks = hexMarks(layout, hexRestCamera(layout, { x: 0, y: 0, width: 800, height: 600 }), T, () => 1);
    const capabilities = new Set(layout.tiles.filter((tile) => tile.kind === "capability").map((tile) => tile.id));
    const fills = marks.filter((mark) => capabilities.has(mark.id)).map((mark) => mark.fill);
    expect(fills.length).toBe(capabilities.size);
    expect(new Set(fills)).toEqual(new Set([T.face]));
  });
});
