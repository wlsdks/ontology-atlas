import { describe, expect, it } from "vitest";

import type { LayoutPlace, RingSettings } from "@/shared/lib/open-vault/view-layout/branch-layout-wire";
import { DENSITY_GATE_THRESHOLD } from "@/widgets/ontology-map/model/layout/density-gate";
import type { LayoutGraphNode } from "@/widgets/ontology-map/model/layout/layout";
import { computeRelaxScope } from "@/widgets/ontology-map/ui/world/framing/density-fold";

import { mapRingsOf } from "../../helpers/radial-layouts";

/**
 * What a map without a domain folds behind a chip never moves what it shows, and stands clear of it
 * and of itself from the start, so opening the chip moves nothing.
 */

const RADII = { project: 30, domain: 17, capability: 11, element: 7 };
const SETTINGS: RingSettings = { rings: { domain: 250, capability: 145, element: 90 }, radii: RADII, fanMost: DENSITY_GATE_THRESHOLD, structure: "fan" };

/** Two capabilities whose crowds face each other, so their fans overlap where nothing parts them. */
function twoCrowds(childCount: number): LayoutGraphNode[] {
  const nodes: LayoutGraphNode[] = [
    { id: "p", kind: "project", parentId: null },
    { id: "c0", kind: "capability", parentId: "p" },
    { id: "c1", kind: "capability", parentId: "p" },
  ];
  for (let i = 0; i < childCount; i += 1) {
    nodes.push({ id: `a${i}`, kind: "element", parentId: "c0" }, { id: `b${i}`, kind: "element", parentId: "c1" });
  }
  return nodes;
}

/** Pairs standing on each other, at least one of them folded. */
function overlaps(nodes: readonly LayoutGraphNode[], places: ReadonlyMap<string, LayoutPlace>, shown: ReadonlySet<string>): number {
  let count = 0;
  nodes.forEach((a, i) => {
    for (const b of nodes.slice(i + 1)) {
      if (shown.has(a.id) && shown.has(b.id)) continue;
      const [p, q] = [places.get(a.id)!, places.get(b.id)!];
      if (Math.hypot(p.x - q.x, p.y - q.y) < RADII[a.kind] + RADII[b.kind] - 0.01) count += 1;
    }
  });
  return count;
}

const NODES = twoCrowds(DENSITY_GATE_THRESHOLD * 4);
const SHOWN = computeRelaxScope(NODES);

describe("what a chip folds on the rings", () => {
  it("is the crowds the density gate folds", () => {
    expect([...SHOWN].sort()).toEqual(["c0", "c1", "p"]);
  });

  it("stands clear of everything, though its seeds overlap", () => {
    expect(overlaps(NODES, mapRingsOf(NODES, SETTINGS, SHOWN, false), SHOWN)).toBeGreaterThan(0);
    expect(overlaps(NODES, mapRingsOf(NODES, SETTINGS, SHOWN), SHOWN)).toBe(0);
  });

  it("moves nothing shown, however many there are", () => {
    const placed = mapRingsOf(NODES, SETTINGS, SHOWN);
    const few = twoCrowds(DENSITY_GATE_THRESHOLD + 1);
    const ofFew = mapRingsOf(few, SETTINGS, computeRelaxScope(few));
    for (const id of SHOWN) expect(placed.get(id), id).toEqual(ofFew.get(id));
  });
});
