import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { createTranslator } from "use-intl";
import { expect } from "vitest";

import storefrontManifest from "@/entities/docs-vault/data/sample-storefront.manifest.json";
import type { VaultManifest, VaultOntologyDerivation } from "@/entities/docs-vault";
import { deriveOntologyFromVault } from "@/entities/docs-vault/lib/derive-ontology-from-vault";
import { buildLocalManifest } from "@/entities/docs-vault/lib/local-manifest/build-local-manifest.fixture";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import { decodeFlatLayoutReply, encodeFlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-wire";
import { buildDialModel } from "@/widgets/ontology-map/dial/dial-model";
import type { DialLabels, DialModel, Point } from "@/widgets/ontology-map/dial/dial-shapes";
import { circularDomainOrder } from "@/widgets/ontology-map/dial/order";
import type { FittedLayout, FittedScales, FlatGraphFrame, RememberedPins } from "@/widgets/ontology-map/flat-graph/flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "@/widgets/ontology-map/flat-graph/flat-layout-request";
import { layoutFlatGraph } from "@/widgets/ontology-map/flat-graph/drained-layout.fixture";
import { domainTitleBlocks, hubBlockReachPx } from "@/widgets/ontology-map/flat-graph/names/titles";
import { resolveFlatGraphTokens } from "@/widgets/ontology-map/flat-graph/tokens";
import {
  directRelations,
  readContainmentTree,
  rollDirectedDomainFlows,
  rollDomainDependencies,
  rollRelatesCapabilityPairs,
  rollRelatesDomainPairs,
  type TreeInputEdge,
  type TreeInputNode,
} from "@/widgets/ontology-map/model/containment-tree";
import { MemoryVault } from "@/tests/helpers/memory-vault";

import en from "../../messages/en.json";
import ja from "../../messages/ja.json";
import ko from "../../messages/ko.json";
import zh from "../../messages/zh.json";
import { askLayoutProgramSync } from "../../scripts/design/look/layout-program.mjs";
import { siteDataProgramPath, siteDataRefusal } from "../../scripts/packaging/build-site-data.mjs";
import { generateScaleVault } from "../../scripts/perf/gen-scale-vault.mjs";

/**
 * The Rust layout against the TypeScript layout it replaces, for the parity test and its sweep:
 * dial models made as the world build makes them, title blocks measured in Pretendard from today's
 * `names/titles.ts`, both layouts of one input, and their displacement. The bound is the goldens'
 * tight one (`src-tauri/crates/map-layout/tests/golden_layout.rs`), in median nearest-neighbour
 * distances of the TypeScript picture; a case over it is a divergence to find, never a bound to loosen.
 */
export const TIGHT_P95 = 0.001;
export const TIGHT_LARGEST = 0.01;
/**
 * How far apart, relative to the TypeScript value, the two fitted scales may be: rounding, never a
 * visible change. Each is the picture's extent over the area, and the runtimes' sines and cosines
 * round the extents differently.
 */
const FITTED_SCALE_RELATIVE = 1e-12;

const ROOT = process.cwd();
export const FACE = "Pretendard Variable";
const PRETENDARD = join(ROOT, "node_modules/pretendard/dist/public/variable/PretendardVariable.ttf");
const DIAL_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

export const PARITY_LOCALES = ["en", "ko", "ja", "zh"] as const;
export type ParityLocale = (typeof PARITY_LOCALES)[number];
const MESSAGES = { en, ko, ja, zh };

function runSiteData(args: readonly string[], input: Uint8Array): Buffer {
  const refusal = siteDataRefusal(ROOT);
  if (refusal) throw new Error(`The parity test lays out with the app's Rust code, and ${refusal}`);
  const run = spawnSync(siteDataProgramPath(ROOT), args, { input, maxBuffer: 256 * 1024 * 1024 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`site-data ${args.join(" ")} exited ${run.status}: ${run.stderr.toString()}`);
  return run.stdout;
}

function cssValues(): Map<string, string> {
  const values = new Map<string, string>();
  for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
    const css = readFileSync(join(ROOT, file), "utf8");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
}

export const PARITY_TOKENS = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");

/** The labels the app builds from `mapDial` (`use-topology-scene-controls.tsx`) in one locale. */
function dialLabels(locale: ParityLocale): DialLabels {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "mapDial" });
  return {
    units: (capabilities, elements) => t("units", { capabilities, elements }),
    stale: (count) => t("stale", { count }),
    orphans: (count) => t("orphans", { count }),
    more: (count) => t("more", { count }),
    moreMembers: (count) => t("moreMembers", { count }),
    lessMembers: (count) => t("lessMembers", { count }),
    connectionCount: (count) => t("connectionCount", { count }),
    ring: (min, max) => (max === null ? t("ringAtLeast", { min }) : min === 0 ? t("ringAtMostOne") : t("ringBetween", { min, max })),
    reading: (read, total) => t("reading", { read, total }),
    settling: () => t("settling"),
    linksShown: (shown, total) => t("linksShown", { shown, total }),
    noDomain: (count) => t("noDomain", { count }),
    reachNeeds: (count) => t("reachNeeds", { count }),
    reachNeededBy: (count) => t("reachNeededBy", { count }),
    reachNone: () => t("reachNone"),
  };
}

/**
 * Title blocks as the world build makes them, with widths from the Pretendard file the site ships:
 * one pass records every text and font asked for, `site-data measure` answers them, and a second
 * pass reads the widths back. The area is the caller's, so one measure serves every area.
 */
export function frameOf(model: DialModel, areaPx: { width: number; height: number } | null, locale: ParityLocale = "en"): FlatGraphFrame {
  const asked = new Map<string, { text: string; weight: number; px: number }>();
  const fontOf = (font: string) => {
    const [, weight, px] = /^(\d+) (\d+(?:\.\d+)?)px /.exec(font) ?? [];
    if (weight === undefined || px === undefined) throw new Error(`a font the measure cannot read: ${font}`);
    return { weight: Number(weight), px: Number(px) };
  };
  const keyOf = (text: string, font: string) => `${font}\u0000${text}`;
  const labels = dialLabels(locale);
  const blocks = (measureText: (text: string, font: string) => number) => {
    const title = { model, tokens: PARITY_TOKENS.paint, labels, measureText, fontFamily: FACE };
    return { titles: domainTitleBlocks(title), compactTitles: domainTitleBlocks(title, "name") };
  };
  blocks((text, font) => {
    asked.set(keyOf(text, font), { text: text.normalize("NFC"), ...fontOf(font) });
    return 0;
  });
  const question = JSON.stringify({ texts: [...asked.values()] });
  const { widths } = JSON.parse(runSiteData(["measure", "--font", PRETENDARD], new TextEncoder().encode(question)).toString("utf8")) as { widths: number[] };
  const widthOf = new Map([...asked.keys()].map((key, k) => [key, widths[k]!]));
  const { titles, compactTitles } = blocks((text, font) => widthOf.get(keyOf(text, font))!);
  return { areaPx, titles, compactTitles, capDiscPx: PARITY_TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: PARITY_TOKENS.paint }) };
}

/** The model the world build makes from a derivation's dial kinds (`build-dial-world.ts`). */
export function modelOf(nodes: readonly { id: string; kind: string; label: string }[], edges: readonly { source: string; target: string; type: string }[]): DialModel {
  const treeNodes: TreeInputNode[] = nodes.filter((n) => DIAL_KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.label, kind: n.kind as TreeInputNode["kind"] }));
  const treeEdges: TreeInputEdge[] = edges.map((e) => ({ source: e.source, target: e.target, kind: isContainmentRelation(e.type) ? "contains" : "depends", relationType: e.type }));
  const tree = readContainmentTree(treeNodes, treeEdges);
  const dependencies = rollDomainDependencies(tree, treeEdges);
  return buildDialModel({
    tree,
    dependencies,
    flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, treeEdges)),
    elementIds: treeNodes.filter((n) => n.kind === "element").map((n) => n.id),
    relates: rollRelatesCapabilityPairs(tree, treeEdges),
    direct: directRelations(treeEdges),
  });
}

export function derivationModel(derivation: VaultOntologyDerivation): DialModel {
  return modelOf(
    derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.title ?? n.id })),
    derivation.edges.map((e) => ({ source: e.from, target: e.to, type: e.type })),
  );
}

/** The storefront sample as `/sample` names it in one locale (`sample-map-graph.ts`): display names, no self-edges. */
export function storefrontModel(locale: ParityLocale = "en"): DialModel {
  const derivation = deriveOntologyFromVault(storefrontManifest as unknown as VaultManifest);
  return modelOf(
    derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.displayLocales?.[locale] || n.display || n.title })),
    derivation.edges.filter((e) => e.from !== e.to).map((e) => ({ source: e.from, target: e.to, type: e.type })),
  );
}

/** `scripts/perf/gen-scale-vault.mjs` at this many files of the `all` shape, read as the app reads a folder. */
export async function synthModel(files: number): Promise<DialModel> {
  const folder = mkdtempSync(join(tmpdir(), "flat-layout-parity-"));
  try {
    generateScaleVault(folder, files, "all");
    const texts: Record<string, string> = {};
    const walk = (dir: string) => {
      for (const name of readdirSync(dir).sort()) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".md")) texts[relative(folder, path)] = readFileSync(path, "utf8");
      }
    };
    walk(folder);
    const { manifest } = await buildLocalManifest(new MemoryVault(texts).root("vault"));
    return derivationModel(deriveOntologyFromVault(manifest));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Both layouts of one input: TypeScript in this process, Rust through the wire and the program. */
export function bothLayouts(model: DialModel, frame: FlatGraphFrame | null, pins: RememberedPins | null): { typescript: FittedLayout; rust: FittedLayout } {
  const { order } = circularDomainOrder(model, null);
  const typescript = layoutFlatGraph(model, order, PARITY_TOKENS.layout, pins, frame);
  const request = toFlatLayoutRequest(model, order, PARITY_TOKENS.layout, pins, frame, 1);
  const { bytes, ids } = encodeFlatLayoutRequest(request);
  const reply = decodeFlatLayoutReply(askLayoutProgramSync(bytes), ids);
  expect(reply.outcome, "Rust answered with the seeded placement").toBe("settled");
  return { typescript, rust: fromFlatLayoutReply(reply, request) };
}

/** The median distance from each point to its nearest other point; a sweep over x. */
function medianNearestNeighbour(points: readonly Point[]): number {
  const byX = points.toSorted((a, b) => a.x - b.x);
  const nearest = byX.map(() => Infinity);
  for (let i = 0; i < byX.length; i += 1) {
    for (let j = i + 1; j < byX.length && byX[j]!.x - byX[i]!.x < nearest[i]!; j += 1) {
      const d = Math.hypot(byX[j]!.x - byX[i]!.x, byX[j]!.y - byX[i]!.y);
      nearest[i] = Math.min(nearest[i]!, d);
      nearest[j] = Math.min(nearest[j]!, d);
    }
  }
  for (let i = byX.length - 1; i >= 0; i -= 1) {
    for (let j = i - 1; j >= 0 && byX[i]!.x - byX[j]!.x < nearest[i]!; j -= 1) {
      nearest[i] = Math.min(nearest[i]!, Math.hypot(byX[i]!.x - byX[j]!.x, byX[i]!.y - byX[j]!.y));
    }
  }
  return nearest.toSorted((a, b) => a - b)[Math.floor(nearest.length / 2)]!;
}

export interface Parity {
  nodes: number;
  unit: number;
  p95: number;
  largest: number;
  farthest: { id: string; moved: number }[];
}

/** Displacement of every concept in median nearest-neighbour units of the TypeScript picture. */
export function parityOf(typescript: FittedLayout, rust: FittedLayout): Parity {
  const ids = [...typescript.positions.keys()];
  const unit = medianNearestNeighbour(ids.map((id) => typescript.positions.get(id)!));
  const moved = ids.map((id) => {
    const a = typescript.positions.get(id)!;
    const b = rust.positions.get(id)!;
    return { id, moved: Math.hypot(a.x - b.x, a.y - b.y) / unit };
  });
  const sorted = moved.map((m) => m.moved).toSorted((a, b) => a - b);
  return {
    nodes: ids.length,
    unit,
    p95: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)]!,
    largest: sorted.at(-1)!,
    farthest: moved.toSorted((a, b) => b.moved - a.moved).slice(0, 5),
  };
}

/**
 * Each map area of the grid where the Rust picture leaves the TypeScript one past the tight bound,
 * one line each, for the sweeps. O(widths · heights) layouts a side.
 */
export function areasOverTheBound(model: DialModel, locale: ParityLocale, widthsPx: readonly number[], heightsPx: readonly number[]): string[] {
  const titled = frameOf(model, null, locale);
  const over: string[] = [];
  for (const width of widthsPx) {
    for (const height of heightsPx) {
      const { typescript, rust } = bothLayouts(model, { ...titled, areaPx: { width, height } }, null);
      const parity = parityOf(typescript, rust);
      if (parity.p95 <= TIGHT_P95 && parity.largest <= TIGHT_LARGEST) continue;
      over.push(`${width}x${height}: p95 ${parity.p95.toExponential(3)}, largest ${parity.largest.toExponential(3)} (${parity.farthest[0]!.id}); fitted at ${typescript.fittedAt?.worldPerPx} / ${typescript.fittedAt?.memberWorldPerPx}, Rust ${rust.fittedAt?.worldPerPx} / ${rust.fittedAt?.memberWorldPerPx}`);
    }
  }
  return over;
}

/** `from`, then every `step` up to `to`. */
export function stepsPx(from: number, to: number, step: number): number[] {
  return Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => from + k * step);
}

function clustersOf(layout: FittedLayout) {
  return layout.clusters.map((c) => ({ domainId: c.domainId, items: c.items.map((it) => ({ id: it.id, direct: it.direct, elementIds: [...it.elementIds] })) }));
}

/** The fitted scales, the area exactly and each scale within `FITTED_SCALE_RELATIVE` of TypeScript's. */
function expectSameScales(name: string, typescript: FittedScales | undefined, rust: FittedScales | undefined): void {
  if (typescript === undefined || rust === undefined) {
    expect(rust, `${name}: fitted at other scales`).toEqual(typescript);
    return;
  }
  expect({ width: rust.areaWidthPx, height: rust.areaHeightPx }, `${name}: fitted to another area`).toEqual({ width: typescript.areaWidthPx, height: typescript.areaHeightPx });
  for (const scale of ["worldPerPx", "memberWorldPerPx"] as const) {
    const apart = Math.abs(rust[scale] - typescript[scale]) / typescript[scale];
    expect(apart, `${name}: ${scale} ${rust[scale]}, TypeScript's ${typescript[scale]}`).toBeLessThanOrEqual(FITTED_SCALE_RELATIVE);
  }
}

export function expectSamePicture(name: string, typescript: FittedLayout, rust: FittedLayout): void {
  expect([...rust.positions.keys()], `${name}: other concepts, or another order`).toEqual([...typescript.positions.keys()]);
  expect(clustersOf(rust), `${name}: other clusters`).toEqual(clustersOf(typescript));
  expect(rust.orphanIds, `${name}: other orphans`).toEqual(typescript.orphanIds);
  expect(rust.compactTitles, `${name}: the fit chose other titles`).toBe(typescript.compactTitles);
  expectSameScales(name, typescript.fittedAt, rust.fittedAt);
  const parity = parityOf(typescript, rust);
  console.log(`${name}: ${parity.nodes} concepts, compact titles ${typescript.compactTitles}, fitted at ${typescript.fittedAt?.worldPerPx}, unit ${parity.unit.toFixed(3)}, p95 ${parity.p95.toExponential(3)}, largest ${parity.largest.toExponential(3)}; farthest ${parity.farthest.map((f) => `${f.id} ${f.moved.toExponential(2)}`).join(", ")}`);
  expect(parity.p95, `${name}: p95 displacement`).toBeLessThanOrEqual(TIGHT_P95);
  expect(parity.largest, `${name}: largest displacement, farthest ${JSON.stringify(parity.farthest)}`).toBeLessThanOrEqual(TIGHT_LARGEST);
  for (const c of typescript.clusters) {
    const footprint = rust.clusterByDomain.get(c.domainId)!.footprint;
    expect(Math.abs(footprint - c.footprint) / parity.unit, `${name}: ${c.domainId} footprint`).toBeLessThanOrEqual(TIGHT_LARGEST);
  }
}
