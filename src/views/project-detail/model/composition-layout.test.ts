import { describe, expect, it } from "vitest";

import {
  compositionCells,
  compositionMetrics,
  layoutCell,
  layoutComposition,
  slotOf,
  type BlockLayout,
  type CellLayout,
  type CompositionCell,
  type DomainLayout,
  type MeasureText,
} from "./composition-layout";
import type { DomainCompositionRow } from "./domain-composition";

/** 7px per character in body type, 6px in label type: close enough to Pretendard at 13 and 11.5px. */
const measure: MeasureText = (text, size) => text.length * (size === "body" ? 7 : 6);

function cell(title: string, elements: number, overrides: Partial<CompositionCell> = {}): CompositionCell {
  return {
    id: `capability:${title}`,
    capabilityId: `capability:${title}`,
    title,
    docSlug: null,
    elementCount: elements,
    weight: 1 + elements,
    elements: Array.from({ length: elements }, (_, index) => ({ id: `element:${title}-${index}`, title: `${title} part ${index}` })),
    ...overrides,
  };
}

function domain(id: string, capabilities: { title: string; elements: number }[], loose = 0): DomainCompositionRow {
  const elementCount = capabilities.reduce((sum, capability) => sum + capability.elements, 0) + loose;
  return {
    id,
    title: id,
    definition: null,
    capabilityCount: capabilities.length,
    elementCount,
    total: capabilities.length + elementCount,
    capabilities: capabilities.map(({ title, elements }) => {
      const { capabilityId, weight, ...rest } = cell(`${id}/${title}`, elements);
      return { ...rest, elements: [...rest.elements], id: capabilityId!, ownElementCount: weight - 1 };
    }),
    looseElements: Array.from({ length: loose }, (_, index) => ({ id: `element:${id}-loose-${index}`, title: `loose ${index}` })),
  };
}

const domainBlocks = (layout: readonly BlockLayout[]) => layout.filter((block): block is DomainLayout => block.kind === "domain");
const drawnCells = (block: DomainLayout) => block.cells.filter((slot): slot is CellLayout => slot.kind === "cell");

describe("layoutComposition", () => {
  const domains = [
    domain("domain:big", [{ title: "Alpha", elements: 5 }, { title: "Beta", elements: 3 }]),
    domain("domain:small", [{ title: "Gamma", elements: 1 }], 2),
  ];

  it("sizes each domain by its census total, and the cells inside by each capability plus its elements", () => {
    const [big, small] = domainBlocks(layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability"));
    // The header says the census total; the cells' weights sum to it.
    expect(big.value).toBe(10);
    expect(small.value).toBe(4);
    // Blocks keep a 6px gap and fill the area edge to edge.
    expect(small.box.x - (big.box.x + big.box.width)).toBe(6);
    expect(big.box.x).toBe(0);
    expect(small.box.x + small.box.width).toBe(1000);
  });

  it("lays capability cells inside the block under its 32px header, 6px in from its edges and 4px apart", () => {
    const [big] = domainBlocks(layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability"));
    const [first, second] = drawnCells(big);
    expect(first.box.x).toBe(big.box.x + 6);
    expect(first.box.y).toBe(32);
    const gapX = second.box.x - (first.box.x + first.box.width);
    const gapY = second.box.y - (first.box.y + first.box.height);
    expect(Math.max(gapX, gapY)).toBe(4);
    expect(Math.max(...big.cells.map((c) => c.box.x + c.box.width))).toBe(big.box.x + big.box.width - 6);
  });

  it("gives a domain's own elements one cell under the loose title, weighted by their count alone", () => {
    const [, small] = domainBlocks(layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability"));
    const loose = drawnCells(small).find((candidate) => candidate.cell.capabilityId === null)!;
    expect(loose.cell).toMatchObject({ id: "domain:small#loose", title: "No capability", elementCount: 2 });
  });

  it("scales its spacing with the reader's text size, so the header never covers the first row", () => {
    const metrics = compositionMetrics(1.25);
    const [big] = domainBlocks(layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability", metrics));
    expect(Math.min(...big.cells.map((slot) => slot.box.y))).toBeGreaterThanOrEqual(big.box.y + 40);
    expect(metrics.cellFloor).toEqual({ width: 80, height: 50 });
  });

  it("returns nothing for a project with no domains", () => {
    expect(layoutComposition([], { width: 800, height: 400 }, measure, "No capability")).toEqual([]);
  });
});

describe("layoutCell", () => {
  it("lists element names when the cell is wide and tall enough for every one", () => {
    const layout = layoutCell(cell("Library", 3), { x: 0, y: 0, width: 200, height: 160 }, measure);
    expect(layout).toMatchObject({ size: "body", elements: "names", elementsShown: 3, moreCount: 0, titleLines: 1, stacked: false });
  });

  it("draws one mark per element when names do not fit, never both", () => {
    const layout = layoutCell(cell("Library", 5), { x: 0, y: 0, width: 110, height: 80 }, measure);
    expect(layout).toMatchObject({ size: "label", elements: "marks", elementsShown: 5, moreCount: 0 });
  });

  it("counts the marks that do not fit as +k", () => {
    const layout = layoutCell(cell("Pay", 40), { x: 0, y: 0, width: 90, height: 60 }, measure);
    expect(layout.elements).toBe("marks");
    expect(layout.elementsShown + layout.moreCount).toBe(40);
    expect(layout.moreCount).toBeGreaterThan(0);
  });

  it("sets the glyph above the name in a cell narrower than 84px", () => {
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 80, height: 120 }, measure).stacked).toBe(true);
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 84, height: 120 }, measure).stacked).toBe(false);
  });

  it("counts the lines a greedy word wrap fills, and says when the name is cut", () => {
    // 49px words and a 7px space in a 100px column: two words need 105px, so each takes a line.
    const wide = layoutCell(cell("aaaaaaa bbbbbbb ccccccc", 0), { x: 0, y: 0, width: 136, height: 200 }, measure);
    expect(wide).toMatchObject({ size: "body", titleLines: 3, truncated: false });
    const short = layoutCell(cell("aaaaaaa bbbbbbb ccccccc", 0), { x: 0, y: 0, width: 136, height: 40 }, measure);
    expect(short).toMatchObject({ titleLines: 1, truncated: true });
  });

  it("wraps a long name to at most three lines, fewer when the cell is short", () => {
    const title = "One two three four five six seven eight nine ten";
    expect(layoutCell(cell(title, 0), { x: 0, y: 0, width: 140, height: 200 }, measure).titleLines).toBe(3);
    expect(layoutCell(cell(title, 0), { x: 0, y: 0, width: 140, height: 40 }, measure).titleLines).toBe(1);
  });

  it("keeps a word whole: a name whose longest word is wider than the cell is one ellipsized line", () => {
    const layout = layoutCell(cell("Internationalization", 0), { x: 0, y: 0, width: 90, height: 120 }, measure);
    expect(layout).toMatchObject({ nowrap: true, titleLines: 1, truncated: true });
  });

  it("drops the name to label type below 120px wide or 64px tall", () => {
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 119, height: 200 }, measure).size).toBe("label");
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 300, height: 63 }, measure).size).toBe("label");
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 120, height: 64 }, measure).size).toBe("body");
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
      title: `c${capabilityIndex} ${"word ".repeat(Math.floor(next() * 4))}`.trim(),
      elements: Math.floor(next() ** 3 * 60),
    }));
    return domain(`domain:${index}-${domainIndex}`, capabilities, next() < 0.3 ? Math.floor(next() * 8) : 0);
  });
}

describe("layoutComposition keeps every drawn rect legible", () => {
  const frames = [
    { width: 342, height: 600, remScale: 1 },
    { width: 1000, height: 690, remScale: 1 },
    { width: 1512, height: 982, remScale: 1 },
    // A 2400×1400 window at the page's 1.1 zoom, in the map's own pixels.
    { width: Math.round(2400 / 1.1), height: Math.round(1400 / 1.1), remScale: 1 },
    { width: 1000, height: 690, remScale: 1.25 },
  ];

  it("meets the floor at both levels, folds only what is hidden, and leaves every concept reachable", () => {
    const next = random(20261209);
    let folds = 0;
    for (let run = 0; run < 60; run += 1) {
      const project = randomProject(next, run);
      for (const frame of frames) {
        const metrics = compositionMetrics(frame.remScale);
        const layout = layoutComposition(project, frame, measure, "No capability", metrics);
        const where = `run ${run} at ${frame.width}×${frame.height}×${frame.remScale}`;
        const reachedDomains = new Set<string>();
        for (const block of layout) {
          expect(block.box.width, where).toBeGreaterThanOrEqual(metrics.blockFloor.width);
          expect(block.box.height, where).toBeGreaterThanOrEqual(metrics.blockFloor.height);
          if (block.kind === "folded-domains") {
            folds += 1;
            expect(block.domains.length, where).toBeGreaterThanOrEqual(2);
            expect(block.concepts, where).toBe(block.domains.reduce((sum, hidden) => sum + Math.max(1, hidden.total), 0));
            for (const hidden of block.domains) reachedDomains.add(hidden.id);
            continue;
          }
          reachedDomains.add(block.domain.id);
          const reachedCells = new Set<string>();
          for (const slot of block.cells) {
            expect(slot.box.width, where).toBeGreaterThanOrEqual(metrics.cellFloor.width);
            expect(slot.box.height, where).toBeGreaterThanOrEqual(metrics.cellFloor.height);
            if (slot.kind === "folded") {
              folds += 1;
              expect(slot.concepts, where).toBe(slot.cells.reduce((sum, hidden) => sum + hidden.weight, 0));
              for (const hidden of slot.cells) reachedCells.add(hidden.id);
            } else reachedCells.add(slot.cell.id);
          }
          expect([...reachedCells].sort(), where).toEqual(compositionCells(block.domain, "No capability").map((each) => each.id).sort());
        }
        expect([...reachedDomains].sort(), where).toEqual(project.map((each) => each.id).sort());
      }
    }
    expect(folds, "the generated projects exercise the fold").toBeGreaterThan(50);
  });
});

describe("slotOf", () => {
  it("finds a drawn cell itself, and a folded capability through the fold that holds it", () => {
    const crowded = domain("domain:crowded", [{ title: "Giant", elements: 200 }, ...Array.from({ length: 30 }, (_, index) => ({ title: `tiny${index}`, elements: 0 }))]);
    const layout = layoutComposition([crowded], { width: 600, height: 400 }, measure, "No capability");
    const [block] = domainBlocks(layout);
    const folded = block.cells.find((slot) => slot.kind === "folded");
    expect(folded, "thirty one-concept capabilities beside a giant do not all fit").toBeDefined();
    if (folded?.kind !== "folded") return;
    expect(slotOf(layout, folded.cells[0].id)).toEqual({ slotId: folded.id, domainId: "domain:crowded" });
    expect(slotOf(layout, "capability:domain:crowded/Giant")).toEqual({ slotId: "capability:domain:crowded/Giant", domainId: "domain:crowded" });
    expect(slotOf(layout, "capability:gone")).toBeNull();
  });
});
