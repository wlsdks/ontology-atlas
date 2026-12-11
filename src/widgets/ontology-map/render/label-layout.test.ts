import { describe, expect, it } from "vitest";

import {
  CLUSTER_CHIP_LABEL_PRIORITY,
  NODE_DISC_LABEL_PRIORITY,
  clampAnchorIntoSafeRect,
  bboxesOverlap,
  ellipsizeToWidth,
  greedyPlaceLabels,
  filterFadingLabelCollisions,
  isSafeRectProtectedLabel,
  isWithinSafeRect,
  resolveLabelPriority,
  ReservedBoxIndex,
  type LabelBBox,
  type LabelCandidate,
  type ReservedBox, floorFlipBaseline } from "./label-layout";

const RECT = { left: 344, right: 880, top: 96, bottom: 704 };

/** The brute-force scan the grid index must agree with: a different owner's box of a lower priority number. */
function scanForeign(bbox: LabelBBox, ownerId: string | undefined, priority: number, reserved: readonly ReservedBox[]): boolean {
  return reserved.some(
    (box) => !(box.ownerId !== undefined && box.ownerId === ownerId) && priority > box.priority && bboxesOverlap(box.bbox, bbox),
  );
}

describe('fading labels during camera travel', () => {
  it('keeps the placed name readable and preserves noncolliding fades', () => {
    const entries = [
      { id: 'departing', placed: false, box: { minX: 5, minY: 0, maxX: 30, maxY: 10 } },
      { id: 'current', placed: true, box: { minX: 0, minY: 0, maxX: 20, maxY: 10 } },
      { id: 'quiet-fade', placed: false, box: { minX: 40, minY: 0, maxX: 60, maxY: 10 } },
      { id: 'second-fade', placed: false, box: { minX: 45, minY: 0, maxX: 65, maxY: 10 } },
    ];
    expect(filterFadingLabelCollisions(entries, entry => entry.placed, entry => entry.box).map(entry => entry.id))
      .toEqual(['current', 'quiet-fade']);
  });
});

describe("isWithinSafeRect", () => {
  it("keeps an anchor inside the visible area", () => {
    expect(isWithinSafeRect(500, 400, RECT)).toBe(true);
  });

  it("rejects an anchor behind the left ReaderLens panel", () => {
    expect(isWithinSafeRect(200, 400, RECT)).toBe(false);
  });

  it("rejects an anchor past the right popover rail", () => {
    expect(isWithinSafeRect(950, 400, RECT)).toBe(false);
  });

  it("rejects an anchor above the top chrome / below the bottom hint", () => {
    expect(isWithinSafeRect(500, 40, RECT)).toBe(false);
    expect(isWithinSafeRect(500, 760, RECT)).toBe(false);
  });
});

describe("bboxesOverlap", () => {
  it("detects overlapping boxes", () => {
    expect(bboxesOverlap({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 5, minY: 5, maxX: 15, maxY: 15 })).toBe(true);
  });

  it("treats edge-touching boxes as non-overlapping", () => {
    expect(bboxesOverlap({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 10, minY: 0, maxX: 20, maxY: 10 })).toBe(false);
  });

  it("detects fully separate boxes as non-overlapping", () => {
    expect(bboxesOverlap({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 30, minY: 30, maxX: 40, maxY: 40 })).toBe(false);
  });
});

describe("greedyPlaceLabels", () => {
  const box = (minX: number): { minX: number; minY: number; maxX: number; maxY: number } => ({
    minX,
    minY: 0,
    maxX: minX + 20,
    maxY: 10,
  });

  it("keeps the higher-priority label when two overlap (project beats element)", () => {
    const candidates: LabelCandidate<string>[] = [
      { priority: 3, order: 0, bbox: box(0), payload: "element" },
      { priority: 0, order: 1, bbox: box(5), payload: "project" },
    ];
    const placed = greedyPlaceLabels(candidates);
    expect(placed.map((p) => p.payload)).toEqual(["project"]);
  });

  it("places non-overlapping labels regardless of priority", () => {
    const candidates: LabelCandidate<string>[] = [
      { priority: 0, order: 0, bbox: box(0), payload: "a" },
      { priority: 3, order: 1, bbox: box(100), payload: "b" },
    ];
    const placed = greedyPlaceLabels(candidates);
    expect(placed.map((p) => p.payload).sort()).toEqual(["a", "b"]);
  });

  it("is deterministic and uses `order` to break ties within a priority", () => {
    const candidates: LabelCandidate<string>[] = [
      { priority: 2, order: 5, bbox: box(4), payload: "second" },
      { priority: 2, order: 1, bbox: box(0), payload: "first" },
    ];
    const placed = greedyPlaceLabels(candidates);
    // Same priority + overlapping → the lower `order` wins.
    expect(placed.map((p) => p.payload)).toEqual(["first"]);
  });
});

describe("ellipsizeToWidth", () => {
  const measureByLength = (s: string) => s.length;

  it("returns the text unchanged when it fits", () => {
    expect(ellipsizeToWidth("short", 10, measureByLength)).toBe("short");
  });

  it("cuts at a path separator, never mid-word", () => {
    // "src/features/docs" (17) + "…" > 12, "src/features" (12)+"…"=13>12,
    // "src" (3)+"…"=4<=12 fits; longest boundary prefix that fits is "src/features"?
    // length budget 14 lets "src/features"(12)+…=13 fit.
    const out = ellipsizeToWidth("src/features/docs-vault-local/live", 14, measureByLength);
    expect(out.endsWith("…")).toBe(true);
    expect(out).toBe("src/features…");
  });

  it("breaks on whitespace boundaries", () => {
    expect(ellipsizeToWidth("hello world foo", 12, measureByLength)).toBe("hello world…");
  });

  it("falls back to a hard cut only for a single unbreakable token", () => {
    const out = ellipsizeToWidth("superlongtokenwithoutbreaks", 10, measureByLength);
    expect(out).toBe("superlong…"); // 9 chars + ellipsis = 10
  });
});

/**
 * (label-clarity, 2026-07) — collision-culling priority ladder: selected >
 * hovered > project/hub > domain > capability > element. Lower number wins
 * `greedyPlaceLabels`. Pure so the ladder itself (independent of kind, once
 * selected/hovered) is unit-tested without a canvas.
 */
describe("resolveLabelPriority", () => {
  const base = { kind: "element" as const, isSelected: false, isHovered: false, isHub: false };

  it("the selected node always wins, regardless of kind", () => {
    expect(resolveLabelPriority({ ...base, kind: "element", isSelected: true })).toBe(
      resolveLabelPriority({ ...base, kind: "project", isSelected: true }),
    );
    expect(resolveLabelPriority({ ...base, isSelected: true })).toBeLessThan(
      resolveLabelPriority({ ...base, kind: "project" }),
    );
  });

  it("hovered beats every kind but loses to selected", () => {
    const hovered = resolveLabelPriority({ ...base, isHovered: true });
    const selected = resolveLabelPriority({ ...base, isSelected: true });
    const project = resolveLabelPriority({ ...base, kind: "project" });
    expect(selected).toBeLessThan(hovered);
    expect(hovered).toBeLessThan(project);
  });

  it("orders plain (non-selected, non-hovered) kinds project/hub > domain > capability > element", () => {
    const project = resolveLabelPriority({ ...base, kind: "project" });
    const hub = resolveLabelPriority({ ...base, kind: "capability", isHub: true });
    const domain = resolveLabelPriority({ ...base, kind: "domain" });
    const capability = resolveLabelPriority({ ...base, kind: "capability" });
    const element = resolveLabelPriority({ ...base, kind: "element" });
    expect(project).toBe(hub); // a hub capability ranks with project, not with plain capability
    expect(project).toBeLessThan(domain);
    expect(domain).toBeLessThan(capability);
    expect(capability).toBeLessThan(element);
  });
});

describe("isSafeRectProtectedLabel: whether a name pushed outside the inset is dropped or pulled back", () => {
  const plain = {
    egoState: "normal" as const,
    isHovered: false,
    trailKept: false,
    kind: "capability" as const,
    isHub: false,
  };

  it("hubs and projects survive without any interaction", () => {
    // Reproduces the measurement: opening a vault mid-session pushed the outermost
    // hub (radius 395) above the top inset (148), leaving an amber ring that was
    // **drawn but nameless** — the asymmetry of culling nodes against the whole
    // viewport while culling this path against the safe rect.
    expect(isSafeRectProtectedLabel({ ...plain, isHub: true })).toBe(true);
    expect(isSafeRectProtectedLabel({ ...plain, kind: "project" })).toBe(true);
    // The hub test is independent of kind: in `resolveLabelPriority` a hub already
    // ranks equal to a project.
    expect(isSafeRectProtectedLabel({ ...plain, kind: "domain", isHub: true })).toBe(true);
  });

  it("what the user is looking at right now survives, as before", () => {
    for (const state of ["center", "neighbor"] as const) {
      expect(isSafeRectProtectedLabel({ ...plain, egoState: state })).toBe(true);
    }
    expect(isSafeRectProtectedLabel({ ...plain, isHovered: true })).toBe(true);
    expect(isSafeRectProtectedLabel({ ...plain, trailKept: true })).toBe(true);
  });

  it("an ordinary bystander is still dropped, otherwise everything piles up at the inset edge", () => {
    expect(isSafeRectProtectedLabel(plain)).toBe(false);
    expect(isSafeRectProtectedLabel({ ...plain, kind: "domain" })).toBe(false);
    expect(isSafeRectProtectedLabel({ ...plain, kind: "element" })).toBe(false);
    expect(isSafeRectProtectedLabel({ ...plain, egoState: "dim" })).toBe(false);
  });
});

describe("clampAnchorIntoSafeRect (Guardian follow-up A)", () => {
  const rect = { left: 344, right: 1500, top: 0, bottom: 900 };

  it("clamps an anchor under the left chrome inset to the inset edge (+margins)", () => {
    const c = clampAnchorIntoSafeRect(200, 450, rect, 40, 12);
    expect(c).toEqual({ x: 344 + 40, y: 450 });
  });

  it("leaves an in-rect anchor untouched", () => {
    expect(clampAnchorIntoSafeRect(800, 450, rect, 40, 12)).toEqual({ x: 800, y: 450 });
  });

  it("clamps both axes at a corner and never inverts on degenerate rects", () => {
    expect(clampAnchorIntoSafeRect(0, 2000, rect, 40, 12)).toEqual({ x: 384, y: 888 });
    const tiny = { left: 0, right: 10, top: 0, bottom: 10 };
    const c = clampAnchorIntoSafeRect(-5, -5, tiny, 40, 12);
    expect(Number.isFinite(c.x)).toBe(true);
    expect(Number.isFinite(c.y)).toBe(true);
  });
});

describe("greedyPlaceLabels: reserved occupancy (cluster chip overlap)", () => {
  const box = (minX: number, maxX: number): { minX: number; minY: number; maxX: number; maxY: number } => ({
    minX,
    maxX,
    minY: 0,
    maxY: 20,
  });
  const candidate = (priority: number, minX: number, maxX: number, id: string): LabelCandidate<string> => ({
    priority,
    order: 0,
    bbox: box(minX, maxX),
    payload: id,
  });
  const chip = { bbox: box(100, 160), priority: CLUSTER_CHIP_LABEL_PRIORITY };

  it("a passive label (element, capability, domain) that overlaps a chip is dropped", () => {
    for (const priority of [3, 4, 5]) {
      const placed = greedyPlaceLabels([candidate(priority, 120, 200, "overlaps")], undefined, [chip]);
      expect(placed.map((c) => c.payload)).toEqual([]);
    }
  });

  it("selected (0) and hovered (1) labels outrank the chip and survive, so a chip never silences the name being looked at", () => {
    for (const priority of [0, 1]) {
      const placed = greedyPlaceLabels([candidate(priority, 120, 200, "attended")], undefined, [chip]);
      expect(placed.map((c) => c.payload)).toEqual(["attended"]);
    }
  });

  it("at equal priority (2) it does not yield to a chip, only to a strictly lower one", () => {
    const placed = greedyPlaceLabels([candidate(2, 120, 200, "tie")], undefined, [chip]);
    expect(placed.map((c) => c.payload)).toEqual(["tie"]);
  });

  it("a label that does not overlap a chip is placed as is, with no ghost reservation", () => {
    const placed = greedyPlaceLabels([candidate(5, 200, 260, "clear")], undefined, [chip]);
    expect(placed.map((c) => c.payload)).toEqual(["clear"]);
  });

  it("without reserved it behaves as before (zero regression)", () => {
    const cands = [candidate(5, 120, 200, "a"), candidate(4, 130, 210, "b")];
    expect(greedyPlaceLabels(cands).map((c) => c.payload)).toEqual(
      greedyPlaceLabels(cands, undefined, []).map((c) => c.payload),
    );
  });
});

describe("node shape reservation: a label never overlays text on a node", () => {
  const box = (minX: number, maxX: number, minY = 0, maxY = 20) => ({ minX, maxX, minY, maxY });
  const disc = { bbox: box(100, 160, 0, 60), priority: NODE_DISC_LABEL_PRIORITY, ownerId: "n1" };

  it("does not yield to its own node's reservation, otherwise every label would vanish", () => {
    // A label always sits directly below (or above) its own node, so it always
    // overlaps its own reservation.
    expect(new ReservedBoxIndex([disc]).overlapsForeign(box(110, 150), "n1", 5)).toBe(false);
  });

  it("a passive label that overlaps another node's shape steps aside", () => {
    for (const priority of [2, 3, 4, 5]) {
      expect(new ReservedBoxIndex([disc]).overlapsForeign(box(110, 150), "other", priority)).toBe(true);
    }
  });

  it("selected (0) and hovered (1) labels do not yield even to another node's shape, since the name being looked at comes first", () => {
    for (const priority of [0, 1]) {
      expect(new ReservedBoxIndex([disc]).overlapsForeign(box(110, 150), "other", priority)).toBe(false);
    }
  });

  it("an ownerless reservation (cluster chip) suppresses an ownerless candidate too", () => {
    const chipOnly = { bbox: box(100, 160), priority: CLUSTER_CHIP_LABEL_PRIORITY };
    expect(new ReservedBoxIndex([chipOnly]).overlapsForeign(box(120, 200), undefined, 4)).toBe(true);
  });

  it("passes when nothing overlaps", () => {
    expect(new ReservedBoxIndex([disc]).overlapsForeign(box(200, 260), "other", 5)).toBe(false);
  });
});

describe("floorFlipBaseline", () => {
  const rect = { left: 0, right: 1448, top: 112, bottom: 806 - 72 };
  it("a slot under the floor band moves above the node when that slot is safe", () => {
    // Node at y 741, radius 19: below-slot baseline ~772, above-slot ~712.
    expect(floorFlipBaseline(551, 772, 712, 741, rect, 806)).toBe(712);
  });
  it("leaves an in-band slot alone", () => {
    expect(floorFlipBaseline(551, 700, 640, 660, rect, 806)).toBeNull();
  });
  it("does not rescue a node that is itself below the canvas", () => {
    expect(floorFlipBaseline(551, 860, 800, 830, rect, 806)).toBeNull();
  });
  it("does not flip when the slot above is outside the safe rect either", () => {
    expect(floorFlipBaseline(1500, 772, 712, 741, rect, 806)).toBeNull();
  });
});

describe("resolveLabelPriority — a lens subject wins the slot", () => {
  const cap = { kind: "capability" as const, isSelected: false, isHovered: false, isHub: false };

  it("puts a path or constellation node in the top band, above a domain and the project", () => {
    expect(resolveLabelPriority({ ...cap, isLensSubject: true })).toBe(0);
    expect(resolveLabelPriority({ ...cap, isLensSubject: true })).toBeLessThan(
      resolveLabelPriority({ ...cap, kind: "domain" }),
    );
    expect(resolveLabelPriority({ ...cap, isLensSubject: true })).toBeLessThan(
      resolveLabelPriority({ ...cap, kind: "project" }),
    );
  });

  it("leaves every other ranking where it was", () => {
    expect(resolveLabelPriority(cap)).toBe(4);
    expect(resolveLabelPriority({ ...cap, isSelected: true })).toBe(0);
    expect(resolveLabelPriority({ ...cap, isHovered: true })).toBe(1);
    expect(resolveLabelPriority({ ...cap, isHub: true })).toBe(2);
    expect(resolveLabelPriority({ ...cap, kind: "domain" })).toBe(3);
    expect(resolveLabelPriority({ ...cap, kind: "element" })).toBe(5);
    expect(resolveLabelPriority({ ...cap, isLensSubject: false })).toBe(4);
  });
});

describe("greedyPlaceLabels — a blocked name tries the slot above", () => {
  const box = (minY: number) => ({ minX: 0, maxX: 40, minY, maxY: minY + 12 });
  const make = (id: string, priority: number, bbox: ReturnType<typeof box>, altBbox?: ReturnType<typeof box>) => ({
    priority, order: 0, bbox, altBbox, ownerId: id, payload: { id },
  });

  it("falls back to the alternate box instead of dropping the name", () => {
    const winner = make("a", 0, box(100));
    const blocked = make("b", 1, box(104), box(40));
    const placed = greedyPlaceLabels([winner, blocked]);
    expect(placed.map((p) => p.payload.id)).toEqual(["a", "b"]);
    const moved = placed.find((p) => p.payload.id === "b")!;
    expect(moved.bbox).toEqual(box(40));
    expect(moved.usedAlt).toBe(true);
  });

  it("still drops the name when the alternate is taken too", () => {
    const first = make("a", 0, box(100));
    const second = make("b", 0, box(40));
    const blocked = make("c", 1, box(104), box(44));
    expect(greedyPlaceLabels([first, second, blocked]).map((p) => p.payload.id)).toEqual(["a", "b"]);
  });

  it("leaves a candidate with no alternate exactly as before", () => {
    const winner = make("a", 0, box(100));
    const blocked = make("b", 1, box(104));
    const placed = greedyPlaceLabels([winner, blocked]);
    expect(placed.map((p) => p.payload.id)).toEqual(["a"]);
    expect(placed[0].usedAlt).toBeUndefined();
  });

  it("prefers the first slot when it is free — the alternate never pre-empts it", () => {
    const only = make("a", 0, box(100), box(40));
    const placed = greedyPlaceLabels([only]);
    expect(placed[0].bbox).toEqual(box(100));
    expect(placed[0].usedAlt).toBeUndefined();
  });
});

describe("an indexed reservation answers exactly what a scan of every box answers", () => {
  const random = (() => {
    let seed = 0x2f6b;
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();
  const randomBox = (span: number, size: number): LabelBBox => {
    const minX = (random() - 0.2) * span;
    const minY = (random() - 0.2) * span;
    return { minX, minY, maxX: minX + random() * size, maxY: minY + random() * size };
  };
  const odd: LabelBBox[] = [
    { minX: Number.NaN, minY: 0, maxX: 10, maxY: 10 },
    { minX: -Infinity, minY: 40, maxX: Infinity, maxY: 44 },
    { minX: 5000, minY: 5000, maxX: 5010, maxY: 5010 },
    { minX: 100, minY: 100, maxX: 100, maxY: 100 },
  ];

  it("agrees on overlap with a foreign reservation, including NaN, infinite and degenerate boxes", () => {
    const reserved: ReservedBox[] = [
      ...Array.from({ length: 2000 }, (_, i) => ({
        bbox: randomBox(1500, 40),
        priority: i % 7 === 0 ? 2 : 1,
        ownerId: i % 11 === 0 ? undefined : `n${i % 300}`,
      })),
      ...odd.map((bbox, i) => ({ bbox, priority: 1, ownerId: `odd${i}` })),
    ];
    const index = new ReservedBoxIndex(reserved);
    for (const query of [...Array.from({ length: 3000 }, () => randomBox(1600, 120)), ...odd]) {
      for (const priority of [0, 1, 2, 5]) {
        const ownerId = random() < 0.5 ? `n${Math.floor(random() * 300)}` : undefined;
        expect(index.overlapsForeign(query, ownerId, priority)).toBe(
          scanForeign(query, ownerId, priority, reserved),
        );
      }
    }
  });

  it("places the same labels as a placer that scans every placed and reserved box", () => {
    const reserved: ReservedBox[] = Array.from({ length: 1500 }, (_, i) => ({
      bbox: randomBox(1200, 16),
      priority: 1,
      ownerId: `n${i}`,
    }));
    const candidates: LabelCandidate<number>[] = Array.from({ length: 1200 }, (_, i) => ({
      priority: 1 + Math.floor(random() * 5),
      order: Math.floor(random() * 50),
      bbox: randomBox(1200, 90),
      altBbox: random() < 0.6 ? randomBox(1200, 90) : undefined,
      ownerId: `n${i}`,
      payload: i,
    }));
    const preferred = new Set(candidates.filter(() => random() < 0.3).map((c) => c.payload));
    const isPreferred = (c: LabelCandidate<number>) => preferred.has(c.payload);
    const scanned: LabelCandidate<number>[] = [];
    const free = (box: LabelBBox, c: LabelCandidate<number>) =>
      !scanForeign(box, c.ownerId, c.priority, reserved) && !scanned.some((p) => bboxesOverlap(p.bbox, box));
    const order = [...candidates].sort(
      (a, b) =>
        a.priority - b.priority ||
        (isPreferred(a) ? 0 : 1) - (isPreferred(b) ? 0 : 1) ||
        a.order - b.order,
    );
    for (const c of order) {
      if (free(c.bbox, c)) scanned.push(c);
      else if (c.altBbox && free(c.altBbox, c)) scanned.push({ ...c, bbox: c.altBbox, usedAlt: true });
    }
    let preferenceReads = 0;
    const placed = greedyPlaceLabels(candidates, (c) => {
      preferenceReads += 1;
      return isPreferred(c);
    }, reserved);
    expect(preferenceReads).toBe(candidates.length);
    expect(placed.map((c) => [c.payload, c.usedAlt === true])).toEqual(scanned.map((c) => [c.payload, c.usedAlt === true]));
    expect(placed.length).toBeGreaterThan(50);
    expect(placed.length).toBeLessThan(candidates.length);
  });

  it("reads only the reservations near each label, not every reservation for every label", () => {
    let reads = 0;
    const reserved: ReservedBox[] = Array.from({ length: 4000 }, (_, i) => {
      const bbox = randomBox(4000, 12);
      return {
        priority: 1,
        ownerId: `n${i}`,
        get bbox() {
          reads += 1;
          return bbox;
        },
      };
    });
    const candidates: LabelCandidate<number>[] = Array.from({ length: 2000 }, (_, i) => ({
      priority: 4,
      order: i,
      bbox: randomBox(4000, 60),
      ownerId: `n${i}`,
      payload: i,
    }));
    greedyPlaceLabels(candidates, undefined, reserved);
    expect(reads).toBeLessThan((reserved.length * candidates.length) / 50);
  });
});
