import { afterAll, describe, expect, it } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { layOutFlatGraph } from "@/tests/helpers/flat-layout";
import { mapModelOf } from "@/tests/helpers/map-model";
import { LABELS, TOKENS } from "@/tests/helpers/map-motion/flat-frames";
import type { Point } from "../dial/dial-shapes";
import type { FittedLayout } from "./flat-graph-shapes";
import { domainTitleBlocks, hubBlockReachPx } from "./names/titles";
import { claimFlatGraphFolder, flatGraphPins, settleFlatGraph } from "./scene";

const measure = (text: string) => text.length * 6.5;
const T = TOKENS.layout;

/** How far a capability's fan reaches: the layout's own rule, `cluster.rs` `item_reach`. */
const reachOf = (elements: number) =>
  elements === 0 ? T.capSpacing / 2 : Math.max(T.capSpacing / 2, T.elementHole + T.elementPitch * Math.sqrt(elements / Math.PI / 0.62));

/** A folder written one save at a time, each drawn before the next as a person watching sees it. */
function writtenFolder(name: string) {
  const nodes: MapConcept[] = [{ id: "project:p", label: "Project", kind: "project" }];
  const edges: MapRelation[] = [];
  claimFlatGraphFolder(name);
  const save = (settling?: ReadonlySet<string>): FittedLayout => {
    const model = mapModelOf([...nodes], [...edges]);
    const input = { model, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "product" };
    const frame = {
      areaPx: { width: 1300, height: 840 },
      titles: domainTitleBlocks(input),
      compactTitles: domainTitleBlocks(input, "name"),
      capDiscPx: TOKENS.paint.capDiscMaxPx,
      hubPx: hubBlockReachPx(input),
    };
    const layout = layOutFlatGraph(model, T, flatGraphPins(name, model, "product", settling), frame);
    settleFlatGraph(name, model, layout, "settled", "product");
    return layout;
  };
  const add = (id: string, parent: string) => {
    const kind = id.split(":")[0] as MapConcept["kind"];
    nodes.push({ id, label: id.slice(kind.length + 1), kind });
    edges.push({ source: parent, target: id, relationType: "contains" });
  };
  const relate = (source: string, target: string) => edges.push({ source, target, relationType: "depends_on" });
  return { add, relate, save };
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** World units a place may miss by, the layout's own `MEMBER_SLACK`. */
const SLACK = 1;

/** Every two capabilities drawn over each other, and every one nearer another domain than its own. */
function overlaps(layout: FittedLayout): string[] {
  const items = layout.clusters.flatMap((c) => c.items.map((it) => ({ id: it.id, domain: c, at: layout.itemAt.get(it.id)!, reach: reachOf(it.elementIds.length) })));
  const over = items.flatMap((a, i) => items.slice(i + 1).filter((b) => apart(a.at, b.at) < a.reach + b.reach - SLACK).map((b) => `${a.id} over ${b.id}`));
  const lost = items.filter((a) => layout.clusters.some((c) => c !== a.domain && apart(a.at, c.centre) < apart(a.at, a.domain.centre) - SLACK));
  return [...over, ...lost.map((a) => `${a.id} by another domain`)];
}

const movedFrom = (before: FittedLayout, after: FittedLayout) =>
  [...before.positions].filter(([id, at]) => after.positions.has(id) && apart(at, after.positions.get(id)!) > 0.01).map(([id]) => id);

const saysWhere = (id: string, domain: string) => id === `domain:${domain}` || id.includes(`:${domain}c`) || id.startsWith("element:e");

describe("a map that grows by small saves", () => {
  afterAll(() => claimFlatGraphFolder("growth-done"));

  it.each([[8, 8], [12, 8]])("moves nothing as %i domains each gain %i capabilities, and settles only a domain left without room", (domains, capabilities) => {
    const folder = writtenFolder(`grown-${domains}-${capabilities}`);
    for (let d = 0; d < domains; d += 1) folder.add(`domain:d${d}`, "project:p");
    let before = folder.save();
    let settles = 0;
    for (let c = 0; c < capabilities; c += 1) {
      for (let d = 0; d < domains; d += 1) {
        const id = `capability:d${d}c${c}`;
        folder.add(id, `domain:d${d}`);
        for (let e = 0; e < 3; e += 1) folder.add(`element:d${d}c${c}e${e}`, id);
        if (c > 0) folder.relate(id, `capability:d${(d + 1) % domains}c${c - 1}`);
        let layout = folder.save();
        expect(movedFrom(before, layout), `moved by ${id}`).toEqual([]);
        expect(layout.crowded ?? [], "it says which domain has no room").toEqual(overlaps(layout).length > 0 ? [`domain:d${d}`] : []);
        if (layout.crowded) {
          const settled = folder.save(new Set(layout.crowded));
          expect(movedFrom(layout, settled).filter((m) => !saysWhere(m, `d${d}`)), `moved as d${d} settled`).toEqual([]);
          layout = settled;
          settles += 1;
        }
        expect(overlaps(layout), `after ${id}`).toEqual([]);
        before = layout;
      }
    }
    // Measured 0 of 64 and 4 of 96 saves.
    expect(settles / (capabilities * domains)).toBeLessThan(0.1);
  });

  it("moves nothing as one capability gains many elements, and settles its domain once they have no room", () => {
    const folder = writtenFolder("elements");
    for (const d of ["a", "b"]) {
      folder.add(`domain:${d}`, "project:p");
      for (let c = 0; c < 6; c += 1) folder.add(`capability:${d}c${c}`, `domain:${d}`);
    }
    let before = folder.save();
    let settles = 0;
    for (let e = 0; e < 60; e += 1) {
      folder.add(`element:e${e}`, "capability:ac0");
      let layout = folder.save();
      expect(movedFrom(before, layout), `with ${e + 1} elements`).toEqual([]);
      if (layout.crowded) {
        expect(layout.crowded).toEqual(["domain:a"]);
        const settled = folder.save(new Set(layout.crowded));
        expect(movedFrom(layout, settled).filter((id) => !saysWhere(id, "a"))).toEqual([]);
        layout = settled;
        settles += 1;
      }
      expect(overlaps(layout), `with ${e + 1} elements`).toEqual([]);
      before = layout;
    }
    expect(settles).toBeGreaterThan(0);
    expect(settles).toBeLessThan(4);
  });
});
