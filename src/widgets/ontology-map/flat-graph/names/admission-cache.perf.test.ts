import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it, vi } from "vitest";

import { isContainmentRelation } from "@/entities/knowledge-graph";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { buildDialModel } from "../../dial/dial-model";
import type { DialLabels, DialModel, Point } from "../../dial/dial-shapes";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../../model/containment-tree";
import { cachedGraphAttention } from "../attention";
import { directItemId, type FittedLayout, type FlatGraphCluster, type FlatGraphItem } from "../flat-graph-shapes";
import { admittedNames, FOCUS_CACHE_MAX } from "../names";
import { resolveFlatGraphTokens } from "../tokens";
import type { NameInput } from "./placed-name";
import { zoomStep } from "./zoom-step";

/** Admissions run, the work a cache dropped at the element-name threshold repeats on every crossing. */
const admissions = { count: 0 };
vi.mock("./admit", async (original) => {
  const real = await original<typeof import("./admit")>();
  return { ...real, admit: (...args: Parameters<typeof real.admit>) => { admissions.count += 1; return real.admit(...args); } };
});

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

/**
 * A placed picture written here rather than laid out, so this measurement needs no layout program:
 * the project at the origin, the domains round it, each domain's items on a sunflower about it and
 * each item's elements on a sunflower about the item. It is not the map's picture, but the paint
 * and name work timed over it is the work the map does. O(concepts).
 */
function handPlacedLayout(model: DialModel): FittedLayout {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const { capSpacing, elementPitch, hubClearance, orphanPitch } = TOKENS.layout;
  const sunflower = (centre: Point, pitch: number, k: number, turn: number): Point => {
    const r = pitch * Math.sqrt(k + 0.5);
    return { x: centre.x + Math.cos(turn + k * golden) * r, y: centre.y + Math.sin(turn + k * golden) * r };
  };
  const itemsOf = (domainId: string): FlatGraphItem[] => {
    const d = model.domainById.get(domainId)!;
    const items = d.capabilityIds.map((id) => ({ id, domainId, direct: false, elementIds: model.capabilityById.get(id)?.elementIds ?? [] }));
    return d.directElementIds.length > 0 ? [...items, { id: directItemId(domainId), domainId, direct: true, elementIds: d.directElementIds }] : items;
  };
  const footprintOf = (items: readonly FlatGraphItem[]) => capSpacing * Math.sqrt(items.length + 1) + elementPitch * Math.sqrt(Math.max(1, ...items.map((it) => it.elementIds.length)) + 1);
  const domains = model.domains.map((d) => ({ id: d.id, items: itemsOf(d.id) }));
  const widest = Math.max(1, ...domains.map((d) => footprintOf(d.items)));
  const ring = Math.max(hubClearance + widest, (domains.length * widest) / Math.PI);
  const positions = new Map<string, Point>();
  const itemAt = new Map<string, Point>();
  const extent = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const grow = (at: Point, reach: number) => {
    extent.minX = Math.min(extent.minX, at.x - reach);
    extent.minY = Math.min(extent.minY, at.y - reach);
    extent.maxX = Math.max(extent.maxX, at.x + reach);
    extent.maxY = Math.max(extent.maxY, at.y + reach);
  };
  if (model.projectId !== null) positions.set(model.projectId, { x: 0, y: 0 });
  const clusters: FlatGraphCluster[] = domains.map(({ id, items }, d) => {
    const angle = (2 * Math.PI * d) / Math.max(1, domains.length);
    const centre = { x: Math.cos(angle) * ring, y: Math.sin(angle) * ring };
    positions.set(id, centre);
    items.forEach((it, k) => {
      const at = sunflower(centre, capSpacing, k + 1, angle);
      itemAt.set(it.id, at);
      if (!it.direct) positions.set(it.id, at);
      it.elementIds.forEach((elementId, j) => positions.set(elementId, sunflower(at, elementPitch, j + 1, k)));
    });
    const footprint = footprintOf(items);
    grow(centre, footprint);
    return { domainId: id, centre, footprint, items };
  });
  const orphanIds = model.orphanIds.filter((id) => !positions.has(id));
  const orphanCentre = { x: 0, y: extent.maxY + orphanPitch * Math.sqrt(orphanIds.length + 1) };
  orphanIds.forEach((id, k) => positions.set(id, sunflower(orphanCentre, orphanPitch, k, 0)));
  if (orphanIds.length > 0) grow(orphanCentre, orphanPitch * Math.sqrt(orphanIds.length + 1));
  return { positions, itemAt, clusters, clusterByDomain: new Map(clusters.map((c) => [c.domainId, c])), orphanIds, extent, compactTitles: false };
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
const layout = handPlacedLayout(model);
const FIT = Math.min(1410 / (layout.extent.maxX - layout.extent.minX), 840 / (layout.extent.maxY - layout.extent.minY));
/** Element names show from twice the fit. */
const PITCH = TOKENS.paint.elementNameSpacingPx / (2 * FIT);
const TRIPS = 8;

it("admits each zoom step once per element-name visibility however often a zoom crosses the threshold", () => {
  const leg = (a: number, b: number) => Array.from({ length: 36 }, (_, i) => FIT * a * Math.pow(b / a, (1 - Math.cos((Math.PI * (i + 1)) / 36)) / 2));
  const scales = Array.from({ length: TRIPS }, () => [...leg(1, 4), ...leg(4, 1)]).flat();
  const shows = (scale: number) => PITCH * scale >= TOKENS.paint.elementNameSpacingPx;
  const pairs = new Set(scales.map((s) => `${zoomStep(s, TOKENS.paint.zoomStepsPerOctave)}|${shows(s)}`)).size;
  const star = cachedGraphAttention(model, "domain:human-workbench", true);
  const attentions: Pick<NameInput, "lit" | "focusId" | "attentionKey" | "selected" | "named" | "reach" | "lines" | "openStarId">[] = [
    { lit: null, focusId: null, attentionKey: "rest", selected: false, named: new Set(), reach: null, lines: [], openStarId: null },
    { lit: star.lit, focusId: star.focusId, attentionKey: star.key, selected: star.selected, named: star.named, reach: star.reach, lines: star.lines, openStarId: "domain:human-workbench" },
  ];
  admissions.count = 0;
  for (const scale of scales) {
    for (const attention of attentions) {
      admittedNames({
        model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: "sans-serif", scale, growth: 1,
        elementLabel: (id) => id, staleByDomain: null, agentFocusId: null, discRadius: () => 4, elementSpacingPx: PITCH * scale, hubCaption: null, ...attention,
      });
    }
  }
  // Measured 2026-12-10: 20 admissions, one per (step, visibility) pair and attention; a cache
  // dropped at each crossing re-admits every step of each leg, 170 in all, growing with the trips.
  expect(admissions.count).toBe(pairs * attentions.length);
});

it("admits again when the font changes, and keeps at most the focus cap of attentions per visibility", () => {
  const scale = FIT;
  const base = {
    model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, growth: 1, scale,
    elementLabel: (id: string) => id, staleByDomain: null, agentFocusId: null, discRadius: () => 4, elementSpacingPx: PITCH * scale, hubCaption: null,
    lit: null, focusId: null, selected: false, named: new Set<string>(), reach: null, lines: [],
  };
  const fresh = handPlacedLayout(model);
  admissions.count = 0;
  admittedNames({ ...base, layout: fresh, fontFamily: "sans-serif", attentionKey: "rest", openStarId: null });
  admittedNames({ ...base, layout: fresh, fontFamily: "sans-serif", attentionKey: "rest", openStarId: null });
  expect(admissions.count).toBe(1);
  admittedNames({ ...base, layout: fresh, fontFamily: "serif", attentionKey: "rest", openStarId: null });
  expect(admissions.count).toBe(2);

  const domainIds = [...model.domainById.keys()];
  const open = (i: number) => admittedNames({ ...base, layout: fresh, fontFamily: "serif", attentionKey: `star-${i}`, openStarId: domainIds[i % domainIds.length]! });
  admissions.count = 0;
  for (let i = 0; i < FOCUS_CACHE_MAX + 8; i += 1) open(i);
  expect(admissions.count).toBe(FOCUS_CACHE_MAX + 8);
  open(0);
  // The first attention left with the cap's clear, so it is admitted again.
  expect(admissions.count).toBe(FOCUS_CACHE_MAX + 9);
});
