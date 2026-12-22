import { describe, expect, it } from "vitest";
import { unnamedDomains } from "./composition-layout";
import type { DomainCompositionRow } from "./domain-composition";
import { overviewLayout } from "./overview-layout";

const domain = (id: string, count: number): DomainCompositionRow => ({
  id,
  title: id,
  definition: null,
  capabilityCount: count,
  elementCount: 0,
  total: count,
  capabilities: Array.from({ length: count }, (_, index) => ({ id: `capability:${id}-${index}`, title: `${id} ${index}`, docSlug: null, elementCount: 0, ownElementCount: 0, elements: [] })),
  looseElements: [],
});
const four = [domain("workbench", 27), domain("agents", 19), domain("meaning", 18), domain("evidence", 16)];
const lay = (width: number, height: number) => overviewLayout(four, { width, height }, 7, "No capability", 1);

describe("overviewLayout", () => {
  it("lets the page scroll in a small window rather than drop a domain or name under six of its concepts", () => {
    // The map's column and the window's rest under the header at 1040x720.
    const small = lay(572, 446);
    expect(small.overflow).toEqual([]);
    expect(small.layout.blocks).toHaveLength(4);
    expect(unnamedDomains(small.layout)).toBe(0);
    expect(small.layout.height).toBeGreaterThan(446);
    expect(small.bandRows, "the band no longer pays for the map").toBe(3);
  });

  it("keeps the map and the band inside a window that names enough of every domain", () => {
    const wide = lay(928, 626);
    expect(unnamedDomains(wide.layout)).toBe(0);
    expect(wide.layout.height).toBeLessThan(626);
  });
});
