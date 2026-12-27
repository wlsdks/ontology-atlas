import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { drawClusterChip, type ClusterChipColors } from "@/widgets/ontology-map/render/cluster-chips";
import {
  CLUSTER_BAR_HEIGHT,
  clusterBarLabel,
  clusterBarRect,
  clusterChipOccupancyRect,
  clusterChipRect,
  clusterControlForm,
  orbitButtonRect,
  type ClusterBarLabels,
} from "@/widgets/ontology-map/render/cluster-chips/control-placement";
import { estimateCanvasTextWidth } from "@/widgets/ontology-map/render/cluster-chips/text-width";
import { DENSITY_GATE_THRESHOLD } from "@/widgets/ontology-map/model/layout/density-gate";
import type { LayoutGraphNode } from "@/widgets/ontology-map/model/layout/layout";
import { mapRingsOf } from "../../helpers/radial-layouts";

/**
 * How a crowded parent is opened on the map, held by rectangles and counts, not snapshots. Draw,
 * hit-testing and label reservation read one decision (`clusterControlForm`): when they diverged, a
 * button was visible but could not be pressed (`draw-hit-lockstep.contract.test.ts`).
 */

const PARENT = { x: 400, y: 300, radius: 17 };
const ANCHOR = { x: 520, y: 300 };
/** The copy actually shown on screen (ko) — measured with this, not the English fallback. */
const KO_BAR_LABELS: ClusterBarLabels = {
  expand: "펼치기",
  expandCount: "{count}개 펼치기",
  collapse: "접기",
};

const chipInput = (over: Partial<Parameters<typeof clusterChipOccupancyRect>[0]> = {}) => ({
  screenX: ANCHOR.x,
  screenY: ANCHOR.y,
  count: 31,
  expanded: false,
  hovered: false,
  focused: true,
  parent: { screenX: PARENT.x, screenY: PARENT.y, screenRadius: PARENT.radius },
  labels: KO_BAR_LABELS,
  ...over,
});

describe("the expand control: a bar above the selected node", () => {
  it("exists only on the selected node", () => {
    expect(clusterControlForm({ focused: false, dockable: true })).toBe("none");
    expect(clusterControlForm({ focused: true, dockable: true })).toBe("bar");
    // It reserves no space either: a phantom reservation makes labels avoid an empty area.
    expect(clusterChipOccupancyRect(chipInput({ focused: false }))).toBeNull();
  });

  it("stands right above the node, as wide as its words", () => {
    const bar = clusterChipOccupancyRect(chipInput())!;
    expect(bar).toEqual(clusterBarRect(PARENT.x, PARENT.y, PARENT.radius, "24개 펼치기", 1));
    expect(bar.w, "the bar got a width with nothing drawn on it").toBeCloseTo(estimateCanvasTextWidth("24개 펼치기", 12) + 20, 6);
    expect(bar.x + bar.w / 2).toBeCloseTo(PARENT.x, 6);
    expect(bar.y + bar.h).toBeLessThan(PARENT.y - PARENT.radius);
    expect(clusterChipOccupancyRect(chipInput({ expanded: true }))).toEqual(clusterBarRect(PARENT.x, PARENT.y, PARENT.radius, "접기", 1));
  });

  /** The `+N more` chip has a synthetic parent id with no node, so docked it would neither draw nor press. */
  it("without a node to stand on it is a pill at its anchor, and is painted", () => {
    const undocked = chipInput({ parent: undefined, count: 9 });
    expect(clusterControlForm({ focused: true, dockable: false })).toBe("pill");
    expect(clusterChipOccupancyRect(undocked)).toEqual(clusterChipRect(ANCHOR.x, ANCHOR.y, "+9", 1));
    const rec = recordingCtx();
    drawClusterChip(rec.ctx, undocked, COLORS);
    expect(rec.ops, "a chip that cannot attach vanished entirely").toContain("fill");
  });
});

describe("a crowd's children", () => {
  /** More children than the threshold (12). */
  const nodes: LayoutGraphNode[] = [
    { id: "p", kind: "project", parentId: null },
    { id: "d", kind: "domain", parentId: "p" },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, kind: "capability" as const, parentId: "d" })),
  ];

  it("fan out inside one wedge, away from what holds their parent", () => {
    // The crowd where it is set out: what stays folded is not parted.
    const points = mapRingsOf(
      nodes,
      { rings: { domain: 300, capability: 120, element: 70 }, radii: { project: 25, domain: 17, capability: 11, element: 7 }, fanMost: DENSITY_GATE_THRESHOLD },
      new Set(["p", "d"]),
      false,
    );
    const parent = points.get("d")!;
    const outward = Math.atan2(parent.y, parent.x);
    for (let i = 0; i < 30; i += 1) {
      const at = points.get(`c${i}`)!;
      const off = Math.atan2(at.y - parent.y, at.x - parent.x) - outward;
      expect(Math.cos(off), `c${i} faces back at the project`).toBeGreaterThan(0.5);
    }
  });
});

/* ── Is it really painted — a recording fake ctx measures what was drawn ──── */

const COLORS: ClusterChipColors = {
  surface: "#15161a",
  border: "#3a3b46",
  plusInk: "#5e6ad2",
  numeralInk: "#8a8a94",
  barInk: "#646471",
  hoverSurface: "#17171d",
  hoverBorder: "#5e6ad2",
  hoverInk: "#787ef6",
};

/**
 * A recording 2D context that collects the **bounding box** of filled rounded
 * rectangles and circles. jsdom has no canvas, so "what was painted where" is
 * measured from path coordinates — rectangles, not snapshots.
 */
function recordingCtx() {
  const points: { x: number; y: number }[] = [];
  const ops: string[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    setLineDash() {},
    moveTo(x: number, y: number) { points.push({ x, y }); },
    lineTo(x: number, y: number) { points.push({ x, y }); },
    arcTo(x1: number, y1: number, x2: number, y2: number) {
      points.push({ x: x1, y: y1 }, { x: x2, y: y2 });
    },
    arc(x: number, y: number, r: number) {
      points.push({ x: x - r, y: y - r }, { x: x + r, y: y + r });
      ops.push("arc");
    },
    fill() { ops.push("fill"); },
    stroke() { ops.push("stroke"); },
    fillText() { ops.push("text"); },
    measureText(text: string) { return { width: text.length * 7 }; },
  };
  const bbox = () => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, bbox, ops, points };
}

describe("what is drawn", () => {
  const drawWith = (focused: boolean) => {
    const rec = recordingCtx();
    drawClusterChip(rec.ctx, chipInput({ focused }), COLORS);
    return rec;
  };

  it("paints a bar above the selected parent", () => {
    const rec = drawWith(true);
    const box = rec.bbox();
    expect(rec.ops, "nothing was painted").toContain("fill");
    // The plate's bottom edge is **above** the node.
    expect(box.maxY).toBeLessThan(PARENT.y - PARENT.radius);
    expect((box.x + box.maxX) / 2).toBeCloseTo(PARENT.x, 0);
    expect(Math.round(box.maxY - box.y)).toBe(CLUSTER_BAR_HEIGHT);
  });

  it("paints nothing on a parent nobody selected", () => {
    expect(drawWith(false).ops).toEqual([]);
  });
});

/**
 * Controls on one node use different compass points so they cannot overlap at any radius or zoom,
 * rather than separating one value on today's screen.
 */
describe("node control bearings: the bar and the orbit button do not fight for space", () => {
  const overlapArea = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
  ): number => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  };

  it("overlap is 0 at any node size and zoom", () => {
    let checked = 0;
    // The radius ladder (element 7 → project 30) multiplied by magnitudeScale (max 1.4) and zoom.
    for (const radius of [7, 11, 17, 24, 30, 42]) {
      for (const scale of [0.85, 1, 1.25, 1.5]) {
        for (const label of ["+2", "+17", "+240", "모두 펼치기", "Expand all"]) {
          const orbit = orbitButtonRect(PARENT.x, PARENT.y, radius);
          const bar = clusterBarRect(PARENT.x, PARENT.y, radius, label, scale);
          expect(
            overlapArea(bar, orbit),
            `bar x orbit overlap (r=${radius} scale=${scale} label=${label})`,
          ).toBe(0);
          checked += 1;
        }
      }
    }
    // Idling guard — running zero combinations means this test looked at nothing.
    expect(checked).toBeGreaterThan(60);
  });

});

/**
 * The bar is a text button. It sits directly above the selected node with a verb and a number saying how
 * many will open.
 */
describe("bar above the head: a text button carrying a verb", () => {
  it("says the verb when collapsed, and the reverse verb when expanded", () => {
    expect(clusterBarLabel({ expanded: false, count: 17, labels: KO_BAR_LABELS }))
      .toBe("펼치기");
    expect(clusterBarLabel({ expanded: true, count: 17, labels: KO_BAR_LABELS }))
      .toBe("접기");
  });

  /**
   * **Never say the same number twice.** A node engraves its total descendant count
   * on its own body (`17`). The old bar said `+17` directly above it — zero
   * information, zero verb. A number is spoken **only when it is information**: "all"
   * when everything opens at once, "N" when it is batched, and that N differs from
   * the engraved count.
   */
  it("says no number when everything opens at once", () => {
    const label = clusterBarLabel({ expanded: false, count: 17, labels: KO_BAR_LABELS });
    expect(label, "the bar repeats the same number as the node engraving").not.toContain("17");
  });

  it("when opening in parts it says the count opening this time, a number different from the engraving", () => {
    const label = clusterBarLabel({ expanded: false, count: 41, labels: KO_BAR_LABELS });
    expect(label).toBe("24개 펼치기");
    expect(label).not.toContain("41");
  });

  /**
   * **There is one ruler for width.** Where the rectangle is built
   * (`clusterBarRect`) there is no canvas, and hit testing and label reservation
   * call the same function. The moment what is measured here diverges from what draw
   * measures, text becomes visible but unclickable.
   *
   * That ruler must also know **CJK double-cell width** — a Latin-based
   * `length × constant` under-estimates Hangul width by nearly 40% (measured at
   * 600 12px: a Hangul syllable is 10.38px).
   */
  it("the width estimator measures Hangul wider than Latin", () => {
    const hangul = estimateCanvasTextWidth("가나다", 12);
    const latin = estimateCanvasTextWidth("abc", 12);
    expect(hangul, "Hangul was computed at the same width as Latin, so the 2-cell width is missing").toBeGreaterThan(latin * 1.4);
  });

  /**
   * The estimate must be **wider than the measurement** — narrower and the text
   * overflows the plate, and beyond the plate is outside the hit rectangle. The
   * measurements below come from headless Chromium at `600 12px -apple-system`
   * (`.qa-scratch/map-affordance/measure.mjs`).
   */
  it("the estimated width never falls narrower than the measured width", () => {
    const measured: [string, number][] = [
      ["모두 펼치기", 55.23],
      ["접기", 20.76],
      ["24개 펼치기", 58.2],
      ["Expand all", 60.02],
      ["Collapse", 50.02],
      ["Expand 24", 60.02],
    ];
    for (const [text, actual] of measured) {
      expect(estimateCanvasTextWidth(text, 12), text).toBeGreaterThanOrEqual(actual);
    }
  });

  it("the names of the two expand controls differ per locale", () => {
    for (const locale of ["ko", "en"] as const) {
      const messages = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as {
        searchWidgets: { hint: Record<string, string> };
        topology: { cluster: Record<string, string> };
      };
      const toolbar = messages.searchWidgets.hint.expandAllLabel;
      const cluster = messages.topology.cluster;
      expect(toolbar, locale).toBeTruthy();
      expect(cluster.barExpandAll, `${locale}: the bar must not keep a second "all" name`).toBeUndefined();
      expect(cluster.barExpand, locale).toBeTruthy();
      expect(cluster.barExpandCount, locale).toContain("{count}");
      for (const [key, value] of Object.entries(cluster)) {
        expect(value, `${locale}.${key} repeats the toolbar's name`).not.toBe(toolbar);
      }
    }
  });
});
