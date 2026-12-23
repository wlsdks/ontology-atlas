import { describe, expect, it } from "vitest";

import {
  compositionCells,
  compositionMetrics,
  hiddenConcepts,
  layoutComposition,
  namingHeight,
  slotOf,
  tilesOf,
  unnamedDomains,
  type BlockLayout,
  type Box,
  type CompositionLayout,
  type DomainLayout,
  type GroupLayout,
} from "./composition-layout";
import type { DomainCompositionRow } from "./domain-composition";

function domain(id: string, capabilities: { title: string; elements: number }[], loose = 0): DomainCompositionRow {
  const elementCount = capabilities.reduce((total, capability) => total + capability.elements, 0) + loose;
  return {
    id,
    title: id,
    definition: null,
    capabilityCount: capabilities.length,
    elementCount,
    total: capabilities.length + elementCount,
    capabilities: capabilities.map(({ title, elements }) => ({
      id: `capability:${id}/${title}`,
      title,
      docSlug: null,
      elementCount: elements,
      ownElementCount: elements,
      elements: Array.from({ length: elements }, (_, index) => ({ id: `element:${id}/${title}-${index}`, title: `${title} part ${index}`, docSlug: null })),
    })),
    looseElements: Array.from({ length: loose }, (_, index) => ({ id: `element:${id}-loose-${index}`, title: `loose ${index}`, docSlug: null })),
  };
}

const domainBlocks = (layout: CompositionLayout) => layout.blocks.filter((block): block is DomainLayout => block.kind === "domain");
const groupsOf = (block: DomainLayout) => block.slots.filter((slot): slot is GroupLayout => slot.kind === "group");
const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;
const inside = (inner: Box, outer: Box) => inner.x >= outer.x && inner.y >= outer.y && right(inner) <= right(outer) && bottom(inner) <= bottom(outer);
const overlaps = (a: Box, b: Box) => a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);

/** The fixture's storefront: orders 3 capabilities (2, 1, 1 elements), settlement 4 (1, 0, 0, 0), catalog 3 (1, 0, 0). */
const storefront = [
  domain("orders", [{ title: "Checkout", elements: 2 }, { title: "Cart", elements: 1 }, { title: "History", elements: 1 }]),
  domain("settlement", [{ title: "Invoice", elements: 1 }, { title: "Ledger", elements: 0 }, { title: "Tax", elements: 0 }, { title: "Probe", elements: 0 }]),
  domain("catalog", [{ title: "Product", elements: 1 }, { title: "Search", elements: 0 }, { title: "Inventory", elements: 0 }]),
];

describe("layoutComposition", () => {
  it("lays the domains as one row of equal columns, the largest first, every concept a tile with its fact line", () => {
    const layout = layoutComposition(storefront, { width: 1000, height: 600 }, "No capability");
    expect(layout.mode).toBe("tiles");
    const [orders, settlement, catalog] = domainBlocks(layout);
    expect([orders, settlement, catalog].map((block) => block.box.y)).toEqual([0, 0, 0]);
    expect(orders.box.x).toBe(0);
    expect(right(catalog.box)).toBe(1000);
    expect(settlement.box.x - right(orders.box)).toBe(8);
    expect(Math.abs(orders.box.width - catalog.box.width), "widths differ by rounding only").toBeLessThanOrEqual(1);
    // A row's columns share one height.
    expect(new Set([orders, settlement, catalog].map((block) => block.box.height)).size).toBe(1);
    const tiles = domainBlocks(layout).flatMap((block) => groupsOf(block).flatMap((group) => group.tiles));
    expect(tiles).toHaveLength(16);
    expect(new Set(tiles.map((tile) => tile.box.height))).toEqual(new Set([56]));
    expect(hiddenConcepts(layout)).toBe(0);
  });

  it("spans a capability's tile over its group and sets its elements side by side when the column has room", () => {
    const layout = layoutComposition(storefront, { width: 1000, height: 600 }, "No capability");
    const checkout = groupsOf(domainBlocks(layout)[0]).find((group) => group.cell.title === "Checkout")!;
    const [capability, first, second] = checkout.tiles;
    expect(capability.role).toBe("capability");
    expect(capability.box.width).toBe(checkout.box.width - 14);
    expect(first.box.y).toBe(second.box.y);
    expect(second.box.x - right(first.box)).toBe(6);
    expect(first.box.y - bottom(capability.box)).toBe(6);
  });

  it("drops the fact line before folding anything when the window is short", () => {
    const layout = layoutComposition(storefront, { width: 1000, height: 300 }, "No capability");
    expect(layout.mode).toBe("chips");
    expect(hiddenConcepts(layout)).toBe(0);
    expect(layout.height).toBeLessThanOrEqual(300);
  });

  it("moves to a second row of domains before folding a column too narrow to hold a tile", () => {
    const layout = layoutComposition(storefront, { width: 480, height: 600 }, "No capability");
    const rows = new Set(domainBlocks(layout).map((block) => block.box.y));
    expect(rows.size).toBe(2);
    expect(hiddenConcepts(layout)).toBe(0);
  });

  it("lines the columns up from row to row and stands each row's folds on one line at the foot", () => {
    const shop = [16, 14, 13, 12, 11, 9, 8, 7, 6].map((count, index) => domain(`d${index}`, Array.from({ length: count }, (_, at) => ({ title: `c${at}`, elements: at % 3 }))));
    const layout = layoutComposition(shop, { width: 1150, height: 810 }, "No capability");
    const drawn = domainBlocks(layout);
    const rows = [...new Set(drawn.map((block) => block.box.y))].map((y) => drawn.filter((block) => block.box.y === y));
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      expect(row.map((block) => block.box.x)).toEqual(rows[0].slice(0, row.length).map((block) => block.box.x));
      const folds = row.flatMap((block) => block.slots.filter((slot) => slot.kind === "folded"));
      expect(new Set(folds.map((fold) => fold.box.y)).size, "one line of folds a row").toBeLessThanOrEqual(1);
    }
    expect(hiddenConcepts(layout), "the case folds something").toBeGreaterThan(0);
  });

  it("in a narrow, short frame still draws domains and their tiles rather than folding every domain", () => {
    const busy = Array.from({ length: 9 }, (_, index) =>
      domain(`d${index}`, Array.from({ length: 6 - Math.floor(index / 3) }, (_, capability) => ({ title: `c${capability}`, elements: capability % 3 }))),
    );
    const layout = layoutComposition(busy, { width: 572, height: 377 }, "No capability");
    const drawn = domainBlocks(layout);
    expect(drawn.length).toBeGreaterThanOrEqual(2);
    expect(drawn.flatMap(groupsOf).flatMap((group) => group.tiles).length).toBeGreaterThanOrEqual(6);
  });

  it("gives a domain's own elements one group with no capability tile", () => {
    const layout = layoutComposition([domain("solo", [{ title: "Gamma", elements: 1 }], 2)], { width: 600, height: 600 }, "No capability");
    const loose = groupsOf(domainBlocks(layout)[0]).find((group) => group.cell.capabilityId === null)!;
    expect(loose.cell).toMatchObject({ id: "solo#loose", title: "No capability", elementCount: 2 });
    expect(loose.tiles.map((tile) => tile.role)).toEqual(["element", "element"]);
  });

  it("scales its spacing with the reader's text size, so the header never covers the first group", () => {
    const metrics = compositionMetrics(1.25);
    const layout = layoutComposition(storefront, { width: 1000, height: 700 }, "No capability", metrics);
    for (const block of domainBlocks(layout)) {
      expect(Math.min(...block.slots.map((slot) => slot.box.y))).toBeGreaterThanOrEqual(block.box.y + 52);
    }
    expect(metrics.tileMinWidth).toBe(160);
  });

  it("returns nothing for a project with no domains", () => {
    expect(layoutComposition([], { width: 800, height: 400 }, "No capability")).toEqual({ blocks: [], height: 0, mode: "tiles" });
  });
});

/** A small deterministic generator, so a failing case reruns the same. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function randomProject(next: () => number, index: number): DomainCompositionRow[] {
  const domainCount = 1 + Math.floor(next() * 14);
  return Array.from({ length: domainCount }, (_, domainIndex) => {
    // Skewed sizes: a few giants among many small domains and capabilities.
    const capabilityCount = Math.floor(next() ** 2 * 40);
    const capabilities = Array.from({ length: capabilityCount }, (_, capabilityIndex) => ({
      title: `c${capabilityIndex}`,
      elements: Math.floor(next() ** 3 * 30),
    }));
    return domain(`domain:${index}-${domainIndex}`, capabilities, next() < 0.3 ? Math.floor(next() * 8) : 0);
  });
}

describe("layoutComposition keeps every drawn tile legible and every concept reachable", () => {
  const frames = [
    { width: 342, height: 600, remScale: 1 },
    { width: 572, height: 340, remScale: 1 },
    { width: 1000, height: 480, remScale: 1 },
    { width: 1100, height: 700, remScale: 1 },
    // A 2400×1400 window at the page's 1.1 zoom, in the map's own pixels.
    { width: 1700, height: 1000, remScale: 1 },
    { width: 1000, height: 480, remScale: 1.25 },
  ];

  it("meets the floors, stays in its frame without overlap, folds two or more, and leaves every concept drawn or folded once", () => {
    const next = random(20261209);
    let conceptFolds = 0;
    let domainFolds = 0;
    for (let run = 0; run < 60; run += 1) {
      const project = randomProject(next, run);
      for (const frame of frames) {
        const metrics = compositionMetrics(frame.remScale);
        const layout = layoutComposition(project, frame, "No capability", metrics);
        const where = `run ${run} at ${frame.width}×${frame.height}×${frame.remScale}`;
        const tileHeight = metrics.tileHeight[layout.mode];
        expect(layout.height, where).toBeLessThanOrEqual(frame.height);
        const reachedDomains: string[] = [];
        const blocks: BlockLayout[] = layout.blocks;
        for (const [index, block] of blocks.entries()) {
          expect(right(block.box), where).toBeLessThanOrEqual(frame.width);
          expect(block.box.height, where).toBeGreaterThanOrEqual(metrics.rowFloor);
          for (const other of blocks.slice(index + 1)) expect(overlaps(block.box, other.box), where).toBe(false);
          if (block.kind === "folded-domains") {
            domainFolds += 1;
            expect(block.domains.length, where).toBeGreaterThanOrEqual(2);
            expect(block.concepts, where).toBe(block.domains.reduce((total, hidden) => total + Math.max(1, hidden.total), 0));
            reachedDomains.push(...block.domains.map((hidden) => hidden.id));
            continue;
          }
          expect(block.box.width, where).toBeGreaterThanOrEqual(metrics.domainFloor);
          reachedDomains.push(block.domain.id);
          const drawn: string[] = [];
          let folded = 0;
          const boxes: Box[] = [];
          for (const slot of block.slots) {
            expect(inside(slot.box, block.box), `${where}: a group leaves its domain`).toBe(true);
            expect(slot.box.y, where).toBeGreaterThanOrEqual(block.box.y + metrics.domainTop - 0.5);
            boxes.push(slot.box);
            if (slot.kind === "folded") {
              conceptFolds += 1;
              folded += slot.concepts;
              expect(slot.concepts, where).toBeGreaterThanOrEqual(2);
              expect(slot.box.width, where).toBeGreaterThanOrEqual(metrics.tileMinWidth);
              continue;
            }
            for (const tile of slot.tiles) {
              expect(inside(tile.box, slot.box), `${where}: a tile leaves its group`).toBe(true);
              expect(tile.box.width, where).toBeGreaterThanOrEqual(metrics.tileMinWidth);
              expect(Math.abs(tile.box.height - tileHeight), where).toBeLessThanOrEqual(1);
              drawn.push(tile.conceptId);
            }
          }
          for (const [first, box] of boxes.entries()) for (const other of boxes.slice(first + 1)) expect(overlaps(box, other), `${where}: groups overlap`).toBe(false);
          const cells = compositionCells(block.domain, "No capability");
          const all = cells.flatMap((cell) => [...(cell.capabilityId ? [cell.capabilityId] : []), ...cell.elements.map((element) => element.id)]);
          expect(new Set(drawn).size, `${where}: a concept is drawn twice`).toBe(drawn.length);
          expect(drawn.length + folded, `${where}: drawn and folded do not add up`).toBe(cells.reduce((total, cell) => total + tilesOf(cell), 0));
          expect(drawn.every((id) => all.includes(id)), where).toBe(true);
        }
        expect(reachedDomains.sort(), where).toEqual(project.map((each) => each.id).sort());
      }
    }
    expect(conceptFolds, "the generated projects exercise the concept fold").toBeGreaterThan(50);
    expect(domainFolds, "the generated projects exercise the domain fold").toBeGreaterThan(5);
  });
});

describe("slotOf", () => {
  it("finds a drawn group itself, and a hidden capability through the fold that holds it", () => {
    const crowded = domain("domain:crowded", [{ title: "Giant", elements: 4 }, ...Array.from({ length: 30 }, (_, index) => ({ title: `tiny${index}`, elements: 0 }))]);
    const layout = layoutComposition([crowded], { width: 600, height: 400 }, "No capability");
    const [block] = domainBlocks(layout);
    const folded = block.slots.find((slot) => slot.kind === "folded");
    expect(folded, "thirty-one capabilities do not all fit in 400px").toBeDefined();
    if (folded?.kind !== "folded") return;
    const hidden = folded.cells.at(-1)!;
    expect(slotOf(layout, hidden.id)).toEqual({ slotId: folded.id, domainId: "domain:crowded" });
    expect(slotOf(layout, "capability:domain:crowded/Giant")).toEqual({ slotId: "capability:domain:crowded/Giant", domainId: "domain:crowded" });
    expect(slotOf(layout, "capability:gone")).toBeNull();
  });
});

describe("namingHeight", () => {
  /** The atlas-code copy's four domains, the case whose cards named one concept at 1040x720. */
  const four = [
    domain("map", Array.from({ length: 9 }, (_, index) => ({ title: `Map ${index}`, elements: 2 })), 3),
    domain("agents", Array.from({ length: 8 }, (_, index) => ({ title: `Agent ${index}`, elements: 1 }))),
    domain("documents", Array.from({ length: 9 }, (_, index) => ({ title: `Doc ${index}`, elements: 1 }))),
    domain("harness", [{ title: "Checks", elements: 1 }, { title: "Rules", elements: 1 }]),
  ];
  const named = (layout: CompositionLayout) => domainBlocks(layout).map((block) => groupsOf(block).flatMap((slot) => slot.tiles).length);

  it.each([[640, 1], [640, 1.2], [900, 1], [420, 1]])("is a height at which every domain names six, or all it holds, %ipx wide at %fx text", (width, scale) => {
    const metrics = compositionMetrics(scale);
    const height = namingHeight(four, width, "No capability", metrics);
    const layout = layoutComposition(four, { width, height }, "No capability", metrics);
    expect(unnamedDomains(layout)).toBe(0);
    expect(named(layout).sort((a, b) => a - b)[0], "Harness holds four").toBe(4);
    expect(named(layout).filter((count) => count < 6)).toHaveLength(1);
    expect(unnamedDomains(layoutComposition(four, { width, height: height - metrics.tileHeight.chips }, "No capability", metrics)), "and no more than that").toBeGreaterThan(0);
  });

  it("gives every domain its six before any domain more when the window has room for them", () => {
    const width = 640;
    const height = namingHeight(four, width, "No capability") + 60;
    expect(unnamedDomains(layoutComposition(four, { width, height }, "No capability"))).toBe(0);
  });
});
