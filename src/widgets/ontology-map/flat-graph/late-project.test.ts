import { expect, it } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { layOutFlatGraph } from "../../../../tests/helpers/flat-layout";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import { LABELS, TOKENS } from "../../../../tests/helpers/map-motion/flat-frames";
import { capabilityDiscRadiusPx, drawnGrowth, graphDiscRadiusPx } from "./marks";
import { domainTitleBlocks, hubBlockReachPx } from "./names/titles";
import { claimFlatGraphFolder, flatGraphPins, holdMainProject, settleFlatGraph } from "./scene";

const FACE = "product";
const paint = TOKENS.paint;
const measureText = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;
const OPENED = { storefront: 10, courier: 2, backoffice: 4, seller: 1, academy: 4 };

/** How far, in px, the disc of a project whose file came after its `late` domains lies over the disc nearest to it on the whole map. */
function overlapPx(areaPx: { width: number; height: number }, capabilities: number, late: number, own: number): { over: string; px: number; moved: string[] } {
  const nodes: MapConcept[] = [];
  const edges: MapRelation[] = [];
  const contains = (source: string, target: string) => edges.push({ source, target, relationType: "contains" });
  const add = (id: string, kind: MapConcept["kind"]) => nodes.push({ id, label: id, kind });
  const addDomain = (id: string, count: number) => {
    add(id, "domain");
    for (let c = 0; c < count; c += 1) {
      add(`${id}-c${c}`, "capability");
      contains(id, `${id}-c${c}`);
    }
  };
  const save = () => {
    const model = holdMainProject("late", mapModelOf([...nodes], [...edges]));
    const input = { model, tokens: paint, labels: LABELS, measureText, fontFamily: FACE };
    const frame = { areaPx, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: paint.capDiscMaxPx, hubPx: hubBlockReachPx(input) };
    const layout = layOutFlatGraph(model, TOKENS.layout, flatGraphPins("late", model, FACE), frame);
    settleFlatGraph("late", model, layout, "settled", FACE);
    return { model, layout };
  };
  for (const [project, domains] of Object.entries(OPENED)) {
    add(project, "project");
    for (let d = 0; d < domains; d += 1) {
      addDomain(`${project}-d${d}`, capabilities);
      contains(project, `${project}-d${d}`);
    }
  }
  claimFlatGraphFolder("another");
  claimFlatGraphFolder("late");
  save();
  for (let d = 0; d < late; d += 1) addDomain(`late-d${d}`, own);
  const before = save().layout;
  add("late", "project");
  for (let d = 0; d < late; d += 1) contains("late", `late-d${d}`);
  const { model, layout } = save();

  const { minX, maxX, minY, maxY } = layout.extent;
  const scale = Math.min(areaPx.width / (maxX - minX), areaPx.height / (maxY - minY), 1);
  const growth = drawnGrowth(model, layout, paint, 1, scale);
  const at = (id: string) => layout.positions.get(id)!;
  const apart = (id: string) => Math.hypot(at(id).x - at("late").x, at(id).y - at("late").y) * scale;
  const radius = (id: string) =>
    model.capabilityById.has(id) ? capabilityDiscRadiusPx(layout, model.domainOf.get(id)!, 0, paint, scale, growth) : graphDiscRadiusPx("domain", 0, paint, growth);
  const discs = nodes.map(({ id }) => id).filter((id) => id !== "late");
  const nearest = discs.map((over) => ({ over, px: graphDiscRadiusPx("project", 0, paint, growth) + radius(over) - apart(over) })).reduce((a, b) => (b.px > a.px ? b : a));
  const moved = [...before.positions].filter(([id, was]) => Math.hypot(at(id).x - was.x, at(id).y - was.y) > 1e-6).map(([id]) => id);
  return { ...nearest, moved };
}

it("draws a project whose file is saved after its domains over none of them, and moves nothing for it", () => {
  const found: string[] = [];
  for (const area of [{ width: 1300, height: 840 }, { width: 1040, height: 700 }, { width: 600, height: 700 }]) {
    for (const capabilities of [3, 6, 9]) for (const late of [2, 3, 4]) for (const own of [0, 2]) {
      const { over, px, moved } = overlapPx(area, capabilities, late, own);
      const label = `${area.width} wide, ${capabilities} capabilities, ${late} late domains of ${own}`;
      expect(moved, label).toEqual([]);
      if (px > 0) found.push(`${label}: ${px.toFixed(1)} px over ${over}`);
    }
  }
  expect(found).toEqual([]);
});
