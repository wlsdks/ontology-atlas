import { afterAll, describe, expect, it } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { layOutFlatGraph } from "@/tests/helpers/flat-layout";
import { mapModelOf } from "@/tests/helpers/map-model";
import { LABELS, TOKENS } from "@/tests/helpers/map-motion/flat-frames";
import type { DialModel, Point } from "../dial/dial-shapes";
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
  const save = (): { model: DialModel; layout: FittedLayout } => {
    const model = mapModelOf([...nodes], [...edges]);
    const input = { model, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "product" };
    const frame = {
      areaPx: { width: 1300, height: 840 },
      titles: domainTitleBlocks(input),
      compactTitles: domainTitleBlocks(input, "name"),
      capDiscPx: TOKENS.paint.capDiscMaxPx,
      hubPx: hubBlockReachPx(input),
    };
    const layout = layOutFlatGraph(model, T, flatGraphPins(name, model, "product"), frame);
    settleFlatGraph(name, model, layout, "settled", "product");
    return { model, layout };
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

/** Every two capabilities drawn over each other, and every one nearer another domain than its own. */
function overlaps(layout: FittedLayout): string[] {
  const items = layout.clusters.flatMap((c) => c.items.map((it) => ({ id: it.id, domain: c, at: layout.itemAt.get(it.id)!, reach: reachOf(it.elementIds.length) })));
  const over = items.flatMap((a, i) => items.slice(i + 1).filter((b) => apart(a.at, b.at) < a.reach + b.reach - 0.5).map((b) => `${a.id} over ${b.id}`));
  const lost = items.filter((a) => layout.clusters.some((c) => c !== a.domain && apart(a.at, c.centre) < apart(a.at, a.domain.centre)));
  return [...over, ...lost.map((a) => `${a.id} by another domain`)];
}

const movedFrom = (before: FittedLayout, after: FittedLayout) =>
  [...before.positions].filter(([id, at]) => after.positions.has(id) && apart(at, after.positions.get(id)!) > 0.01).map(([id]) => id);

describe("a map that grows by small saves", () => {
  afterAll(() => claimFlatGraphFolder("growth-done"));

  it.each([[8, 8], [12, 8]])("lays no domain of %i over another as each gains %i capabilities, and moves only the one that grew", (domains, capabilities) => {
    const folder = writtenFolder(`grown-${domains}-${capabilities}`);
    for (let d = 0; d < domains; d += 1) folder.add(`domain:d${d}`, "project:p");
    let before = folder.save().layout;
    let moves = 0;
    for (let c = 0; c < capabilities; c += 1) {
      for (let d = 0; d < domains; d += 1) {
        const id = `capability:d${d}c${c}`;
        folder.add(id, `domain:d${d}`);
        for (let e = 0; e < 3; e += 1) folder.add(`element:d${d}c${c}e${e}`, id);
        if (c > 0) folder.relate(id, `capability:d${(d + 1) % domains}c${c - 1}`);
        const { model, layout } = folder.save();
        expect(overlaps(layout), `after ${id}`).toEqual([]);
        const moved = movedFrom(before, layout);
        const others = moved.filter((m) => m !== `domain:d${d}` && !m.includes(`:d${d}c`));
        // A domain more than half new is laid out again, so only its own concepts may move then.
        expect(others, `moved by ${id}`).toEqual([]);
        if (c > 1) {
          expect(moved.length === 0 || moved.includes(`domain:d${d}`), "a domain moves whole or not at all").toBe(true);
          if (moved.length > 0) moves += 1;
        }
        expect(model.capabilityById.has(id)).toBe(true);
        before = layout;
      }
    }
    // Measured 11 and 13 of 48 and 72 saves; a domain moving at every save is a map laid out anew.
    expect(moves / ((capabilities - 2) * domains)).toBeLessThan(0.4);
  });

  it("gives a capability that gains many elements in one save the room they take, and moves no neighbour", () => {
    const folder = writtenFolder("elements-at-once");
    for (const d of ["a", "b"]) {
      folder.add(`domain:${d}`, "project:p");
      for (let c = 0; c < 6; c += 1) folder.add(`capability:${d}${c}`, `domain:${d}`);
    }
    const before = folder.save().layout;
    for (let e = 0; e < 60; e += 1) folder.add(`element:${e}`, "capability:a0");
    const { layout } = folder.save();
    expect(overlaps(layout)).toEqual([]);
    const seen = layout.itemAt.get("capability:a0")!;
    const own = layout.clusters.find((c) => c.domainId === "domain:a")!;
    const from = before.clusters.find((c) => c.domainId === "domain:a")!;
    // Beside its own domain the others stand where they stood, whether or not the domain moved.
    for (let c = 1; c < 6; c += 1) {
      const id = `capability:a${c}`;
      const [was, now] = [before.itemAt.get(id)!, layout.itemAt.get(id)!];
      expect(apart({ x: was.x - from.centre.x, y: was.y - from.centre.y }, { x: now.x - own.centre.x, y: now.y - own.centre.y }), id).toBeLessThan(0.01);
    }
    expect(apart(seen, before.itemAt.get("capability:a0")!)).toBeGreaterThan(0.01);
    expect(movedFrom(before, layout).filter((id) => /:b/.test(id))).toEqual([]);
  });

  it("moves a capability only once its elements no longer fit beside its neighbours, and never a neighbour", () => {
    const folder = writtenFolder("elements");
    for (const d of ["a", "b"]) {
      folder.add(`domain:${d}`, "project:p");
      for (let c = 0; c < 6; c += 1) folder.add(`capability:${d}${c}`, `domain:${d}`);
    }
    let before = folder.save().layout;
    let stayed = 0;
    let went = 0;
    for (let e = 0; e < 60; e += 1) {
      folder.add(`element:${e}`, "capability:a0");
      const { layout } = folder.save();
      expect(overlaps(layout), `with ${e + 1} elements`).toEqual([]);
      const moved = movedFrom(before, layout).filter((id) => !id.startsWith("element:"));
      expect(moved.filter((id) => /:b/.test(id)), "the other domain").toEqual([]);
      if (moved.length === 0) stayed += 1;
      else went += 1;
      before = layout;
    }
    expect(went).toBeGreaterThan(0);
    expect(stayed).toBeGreaterThan(went);
  });
});
