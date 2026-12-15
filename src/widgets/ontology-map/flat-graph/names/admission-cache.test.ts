import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { isContainmentRelation } from "@/entities/knowledge-graph";
import { decodeFlatLayoutReply, encodeFlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-wire";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { askLayoutProgramSync } from "../../../../../scripts/design/look/layout-program.mjs";
import { buildDialModel } from "../../dial/dial-model";
import { circularDomainOrder } from "../../dial/order";
import type { DialLabels, DialModel } from "../../dial/dial-shapes";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../../model/containment-tree";
import { cachedGraphAttention } from "../attention";
import type { FlatGraphLayout } from "../flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "../flat-layout-request";
import { admittedNames } from "../names";
import { domainStarIds } from "../open-star";
import { resolveFlatGraphTokens } from "../tokens";
import type { NameAdmission, NameInput } from "./placed-name";
import { zoomStep } from "./zoom-step";

const KINDS = new Set(["project", "domain", "capability", "element"]);

function dogfoodModel(): DialModel {
  const d = frozenVaultDerivation();
  const treeNodes: TreeInputNode[] = (d.nodes as { id: string; kind: string; title?: string }[])
    .filter((n) => KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as TreeInputNode["kind"] }));
  const treeEdges: TreeInputEdge[] = (d.edges as { from: string; to: string; type: string }[])
    .map((e) => ({ source: e.from, target: e.to, kind: isContainmentRelation(e.type) ? "contains" : "depends", relationType: e.type }));
  const tree = readContainmentTree(treeNodes, treeEdges);
  const dependencies = rollDomainDependencies(tree, treeEdges);
  return buildDialModel({
    tree, dependencies, flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, treeEdges)),
    elementIds: treeNodes.filter((n) => n.kind === "element").map((n) => n.id), relates: rollRelatesCapabilityPairs(tree, treeEdges), direct: directRelations(treeEdges),
  });
}

function cssValues(): Map<string, string> {
  const values = new Map<string, string>();
  for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
    const css = readFileSync(join(process.cwd(), file), "utf8");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
}

const TOKENS = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");
const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
};
const measure = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;
const model = dogfoodModel();
/** Laid out by the app's Rust code (`site-data layout`), as the map is. */
const layout: FlatGraphLayout = (() => {
  const request = toFlatLayoutRequest(model, circularDomainOrder(model, null).order, TOKENS.layout, null, null, 1);
  const { bytes, ids } = encodeFlatLayoutRequest(request);
  return fromFlatLayoutReply(decodeFlatLayoutReply(askLayoutProgramSync(bytes), ids), request);
})();
/** The zoom that fits the whole graph in a 1410x840 map. */
const FIT = Math.min(1410 / (layout.extent.maxX - layout.extent.minX), 840 / (layout.extent.maxY - layout.extent.minY));
/** Element names show from twice the fit: the median element pitch that puts the threshold there. */
const PITCH = TOKENS.paint.elementNameSpacingPx / (2 * FIT);

/** A camera easing between `from` and `to` times the fit and back, `trips` times, one scale per 60 Hz frame of a 600 ms zoom. */
function sweep(from: number, to: number, trips: number): number[] {
  const leg = (a: number, b: number) => Array.from({ length: 36 }, (_, i) => FIT * a * Math.pow(b / a, (1 - Math.cos((Math.PI * (i + 1)) / 36)) / 2));
  return Array.from({ length: trips }, () => [...leg(from, to), ...leg(to, from)]).flat();
}

type Attention = Pick<NameInput, "lit" | "focusId" | "attentionKey" | "selected" | "named" | "reach" | "lines" | "openStarId">;
const REST: Attention = { lit: null, focusId: null, attentionKey: "rest", selected: false, named: new Set(), reach: null, lines: [], openStarId: null };
function openStar(domainId: string): Attention {
  const a = cachedGraphAttention(model, domainId, true);
  return { lit: a.lit, focusId: a.focusId, attentionKey: a.key, selected: a.selected, named: a.named, reach: a.reach, lines: a.lines, openStarId: domainId };
}
function selected(capabilityId: string): Attention {
  const a = cachedGraphAttention(model, capabilityId, true);
  return { lit: a.lit, focusId: a.focusId, attentionKey: a.key, selected: a.selected, named: a.named, reach: a.reach, lines: a.lines, openStarId: null };
}

function namesAt(on: FlatGraphLayout, scale: number, attention: Attention): NameAdmission {
  return admittedNames({
    model, layout: on, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
    elementLabel: (id) => id, staleByDomain: null, agentFocusId: null, discRadius: () => 4,
    elementSpacingPx: PITCH * scale, hubCaption: null, ...attention,
  });
}

it.each([
  ["at rest", () => REST],
  ["beside an open star", () => openStar("domain:human-workbench")],
  ["round a selected capability", () => selected(domainStarIds(model, "domain:human-workbench").capabilities[0]!)],
] as const)("admits %s, at each zoom step, the names that element-name visibility's own zoom history admits, however often the zoom crosses the threshold", (_, attentionOf) => {
  const attention = attentionOf();
  const scales = sweep(1, 4, 4);
  const shows = (scale: number) => PITCH * scale >= TOKENS.paint.elementNameSpacingPx;
  const crossings = scales.filter((s, i) => i > 0 && shows(s) !== shows(scales[i - 1]!)).length;
  expect(crossings).toBeGreaterThanOrEqual(7);
  // The step the threshold falls in is asked at both visibilities.
  const threshold = zoomStep(2 * FIT, TOKENS.paint.zoomStepsPerOctave);
  expect(new Set(scales.filter((s) => zoomStep(s, TOKENS.paint.zoomStepsPerOctave) === threshold).map(shows))).toEqual(new Set([false, true]));

  const crossing = { ...layout };
  // Each visibility on a layout of its own sees only its own zooms, so its cache never meets the
  // threshold: what it admits is what the zoom's history at that visibility admits.
  const alone = { false: { ...layout }, true: { ...layout } };
  let namedElements = 0;
  for (const scale of scales) {
    const got = namesAt(crossing, scale, attention);
    const want = namesAt(alone[`${shows(scale)}`], scale, attention);
    // A step rounds to -0 just under the unit scale; the cache's map keys treat it as 0.
    expect(got.step + 0).toBe(zoomStep(scale, TOKENS.paint.zoomStepsPerOctave) + 0);
    expect(got).toEqual(want);
    if (got.names.some((n) => n.role === "element")) namedElements += 1;
  }
  expect(namedElements).toBeGreaterThan(0);
});
