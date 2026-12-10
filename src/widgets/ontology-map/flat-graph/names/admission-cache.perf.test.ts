import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it, vi } from "vitest";

import dogfoodManifest from "@/entities/docs-vault/data/manifest.json";
import type { VaultManifest } from "@/entities/docs-vault";
import { deriveOntologyFromVault } from "@/entities/docs-vault/lib/derive-ontology-from-vault";
import { isContainmentRelation } from "@/entities/knowledge-graph";

import { buildDialModel } from "../../dial/dial-model";
import { circularDomainOrder } from "../../dial/order";
import type { DialLabels, DialModel } from "../../dial/dial-shapes";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../../model/containment-tree";
import { cachedGraphAttention } from "../attention";
import { layoutFlatGraph } from "../layout";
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
  const d = deriveOntologyFromVault(dogfoodManifest as unknown as VaultManifest);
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
const layout = layoutFlatGraph(model, circularDomainOrder(model, null).order, TOKENS.layout, null);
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
  const fresh = layoutFlatGraph(model, circularDomainOrder(model, null).order, TOKENS.layout, null);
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
