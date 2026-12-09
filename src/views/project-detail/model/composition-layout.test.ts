import { describe, expect, it } from "vitest";

import { layoutCell, layoutComposition, type CompositionCell, type MeasureText } from "./composition-layout";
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
    elements: Array.from({ length: elements }, (_, index) => ({ id: `element:${title}-${index}`, title: `${title} part ${index}` })),
    ...overrides,
  };
}

function domain(id: string, capabilities: { title: string; elements: number }[], loose = 0): DomainCompositionRow {
  return {
    id,
    title: id,
    definition: null,
    capabilityCount: capabilities.length,
    elementCount: capabilities.reduce((sum, capability) => sum + capability.elements, 0) + loose,
    total: 0,
    capabilities: capabilities.map(({ title, elements }) => {
      const { capabilityId, ...rest } = cell(title, elements);
      return { ...rest, elements: [...rest.elements], id: capabilityId! };
    }),
    looseElements: Array.from({ length: loose }, (_, index) => ({ id: `element:${id}-loose-${index}`, title: `loose ${index}` })),
  };
}

describe("layoutComposition", () => {
  const domains = [
    domain("domain:big", [{ title: "Alpha", elements: 5 }, { title: "Beta", elements: 3 }]),
    domain("domain:small", [{ title: "Gamma", elements: 1 }], 2),
  ];

  it("sizes each domain by its capabilities plus their elements, and the elements it holds directly", () => {
    const [big, small] = layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability");
    expect(big.value).toBe(6 + 4);
    expect(small.value).toBe(2 + 2);
    // Blocks keep a 6px gap and fill the area edge to edge.
    expect(small.box.x - (big.box.x + big.box.width)).toBe(6);
    expect(big.box.x).toBe(0);
    expect(small.box.x + small.box.width).toBe(1000);
  });

  it("lays capability cells inside the block under its 32px header, 6px in from its edges and 4px apart", () => {
    const [big] = layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability");
    const [first, second] = big.cells;
    expect(first.box.x).toBe(big.box.x + 6);
    expect(first.box.y).toBe(32);
    const gapX = second.box.x - (first.box.x + first.box.width);
    const gapY = second.box.y - (first.box.y + first.box.height);
    expect(Math.max(gapX, gapY)).toBe(4);
    expect(Math.max(...big.cells.map((c) => c.box.x + c.box.width))).toBe(big.box.x + big.box.width - 6);
  });

  it("gives a domain's own elements one cell under the loose title, weighted by their count alone", () => {
    const [, small] = layoutComposition(domains, { width: 1000, height: 600 }, measure, "No capability");
    const loose = small.cells.find((candidate) => candidate.cell.capabilityId === null)!;
    expect(loose.cell).toMatchObject({ id: "domain:small#loose", title: "No capability", elementCount: 2 });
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

  it("wraps a long name to at most three lines, fewer when the cell is short", () => {
    const title = "One two three four five six seven eight nine ten";
    expect(layoutCell(cell(title, 0), { x: 0, y: 0, width: 140, height: 200 }, measure).titleLines).toBe(3);
    expect(layoutCell(cell(title, 0), { x: 0, y: 0, width: 140, height: 40 }, measure).titleLines).toBe(1);
  });

  it("keeps a word whole: a name whose longest word is wider than the cell is one ellipsized line", () => {
    const layout = layoutCell(cell("Internationalization", 0), { x: 0, y: 0, width: 90, height: 120 }, measure);
    expect(layout).toMatchObject({ nowrap: true, titleLines: 1 });
  });

  it("drops the name to label type below 120px wide or 64px tall", () => {
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 119, height: 200 }, measure).size).toBe("label");
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 300, height: 63 }, measure).size).toBe("label");
    expect(layoutCell(cell("Pay", 0), { x: 0, y: 0, width: 120, height: 64 }, measure).size).toBe("body");
  });
});
