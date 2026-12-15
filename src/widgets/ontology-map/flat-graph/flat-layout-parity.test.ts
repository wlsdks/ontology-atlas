import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";

import storefrontManifest from "@/entities/docs-vault/data/sample-storefront.manifest.json";
import type { VaultManifest, VaultOntologyDerivation } from "@/entities/docs-vault";
import { deriveOntologyFromVault } from "@/entities/docs-vault/lib/derive-ontology-from-vault";
import { buildLocalManifest } from "@/entities/docs-vault/lib/local-manifest/build-local-manifest";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import { decodeFlatLayoutReply, encodeFlatLayoutRequest, type FlatLayoutRequest, type FlatLayoutWireModel } from "@/shared/lib/open-vault/flat-layout-wire";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";
import { MemoryVault } from "@/tests/helpers/memory-vault";

import en from "../../../../messages/en.json";
import { askLayoutProgramSync } from "../../../../scripts/design/look/layout-program.mjs";
import { siteDataProgramPath, siteDataRefusal } from "../../../../scripts/packaging/build-site-data.mjs";
import { generateScaleVault } from "../../../../scripts/perf/gen-scale-vault.mjs";
import { buildDialModel } from "../dial/dial-model";
import type { DialLabels, DialModel, Point } from "../dial/dial-shapes";
import { circularDomainOrder } from "../dial/order";
import {
  directRelations,
  readContainmentTree,
  rollDirectedDomainFlows,
  rollDomainDependencies,
  rollRelatesCapabilityPairs,
  rollRelatesDomainPairs,
  type TreeInputEdge,
  type TreeInputNode,
} from "../model/containment-tree";
import type { FittedLayout, FlatGraphFrame, FlatGraphTitle, RememberedPins } from "./flat-graph-shapes";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "./flat-layout-request";
import { layoutFlatGraph } from "./layout";
import { domainTitleBlocks, hubBlockReachPx } from "./names/titles";
import { claimFlatGraphFolder, flatGraphPins, settleFlatGraph } from "./scene";
import { resolveFlatGraphTokens } from "./tokens";

/**
 * The Rust layout against the TypeScript layout it replaces, on the inputs the map sends today:
 * this repository's frozen vault, the storefront sample, a generated folder of 2,000 files and a
 * pinned rebuild, each with title blocks measured in Pretendard from today's `names/titles.ts`.
 * The bound is the goldens' tight one (`src-tauri/crates/map-layout/tests/golden_layout.rs`), in
 * median nearest-neighbour distances of the TypeScript picture; a case over it is a divergence to
 * find, never a bound to loosen.
 */
const TIGHT_P95 = 0.001;
const TIGHT_LARGEST = 0.01;

const ROOT = process.cwd();
const FACE = "Pretendard Variable";
const PRETENDARD = join(ROOT, "node_modules/pretendard/dist/public/variable/PretendardVariable.ttf");
const DIAL_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);
/** Map areas the size of the window the map's stills are taken at, and of a phone. */
const DESKTOP_AREA = { width: 1512, height: 982 };
const PHONE_AREA = { width: 390, height: 844 };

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

const TOKENS = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");

/** The labels the app builds from `mapDial` (`use-topology-scene-controls.tsx`), in English. */
function dialLabels(): DialLabels {
  const t = createTranslator({ locale: "en", messages: en, namespace: "mapDial" });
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

const LABELS = dialLabels();

/**
 * Title blocks as the world build makes them, with widths from the Pretendard file the site ships:
 * one pass records every text and font asked for, `site-data measure` answers them, and a second
 * pass reads the widths back.
 */
function frameOf(model: DialModel, areaPx: { width: number; height: number } | null): FlatGraphFrame {
  const asked = new Map<string, { text: string; weight: number; px: number }>();
  const fontOf = (font: string) => {
    const [, weight, px] = /^(\d+) (\d+(?:\.\d+)?)px /.exec(font) ?? [];
    if (weight === undefined || px === undefined) throw new Error(`a font the measure cannot read: ${font}`);
    return { weight: Number(weight), px: Number(px) };
  };
  const keyOf = (text: string, font: string) => `${font}\u0000${text}`;
  const blocks = (measureText: (text: string, font: string) => number) => {
    const title = { model, tokens: TOKENS.paint, labels: LABELS, measureText, fontFamily: FACE };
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
  return { areaPx, titles, compactTitles, capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx({ model, tokens: TOKENS.paint }) };
}

/** The model the world build makes from a derivation's dial kinds (`build-dial-world.ts`). */
function modelOf(nodes: readonly { id: string; kind: string; label: string }[], edges: readonly { source: string; target: string; type: string }[]): DialModel {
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

function derivationModel(derivation: VaultOntologyDerivation): DialModel {
  return modelOf(
    derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.title ?? n.id })),
    derivation.edges.map((e) => ({ source: e.from, target: e.to, type: e.type })),
  );
}

/** The storefront sample as `/sample` names it in English (`sample-map-graph.ts`): display names, no self-edges. */
function storefrontModel(): DialModel {
  const derivation = deriveOntologyFromVault(storefrontManifest as unknown as VaultManifest);
  return modelOf(
    derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.displayLocales?.en || n.display || n.title })),
    derivation.edges.filter((e) => e.from !== e.to).map((e) => ({ source: e.from, target: e.to, type: e.type })),
  );
}

/** `scripts/perf/gen-scale-vault.mjs` at 2,000 files of the `all` shape, read as the app reads a folder. */
async function synthModel(files: number): Promise<DialModel> {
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
function bothLayouts(model: DialModel, frame: FlatGraphFrame | null, pins: RememberedPins | null): { typescript: FittedLayout; rust: FittedLayout } {
  const { order } = circularDomainOrder(model, null);
  const typescript = layoutFlatGraph(model, order, TOKENS.layout, pins, frame);
  const { bytes, ids } = encodeFlatLayoutRequest(toFlatLayoutRequest(model, order, TOKENS.layout, pins, frame, 1));
  const reply = decodeFlatLayoutReply(askLayoutProgramSync(bytes), ids);
  expect(reply.outcome, "Rust answered with the seeded placement").toBe("settled");
  return { typescript, rust: fromFlatLayoutReply(reply) };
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

interface Parity {
  nodes: number;
  unit: number;
  p95: number;
  largest: number;
  farthest: { id: string; moved: number }[];
}

/** Displacement of every concept in median nearest-neighbour units of the TypeScript picture. */
function parityOf(typescript: FittedLayout, rust: FittedLayout): Parity {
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

function clustersOf(layout: FittedLayout) {
  return layout.clusters.map((c) => ({ domainId: c.domainId, items: c.items.map((it) => ({ id: it.id, direct: it.direct, elementIds: [...it.elementIds] })) }));
}

function expectSamePicture(name: string, typescript: FittedLayout, rust: FittedLayout): void {
  expect([...rust.positions.keys()], `${name}: other concepts, or another order`).toEqual([...typescript.positions.keys()]);
  expect(clustersOf(rust), `${name}: other clusters`).toEqual(clustersOf(typescript));
  expect(rust.orphanIds, `${name}: other orphans`).toEqual(typescript.orphanIds);
  expect(rust.compactTitles, `${name}: the fit chose other titles`).toBe(typescript.compactTitles);
  expect(rust.fittedAt, `${name}: fitted at other scales`).toEqual(typescript.fittedAt);
  const parity = parityOf(typescript, rust);
  console.log(`${name}: ${parity.nodes} concepts, compact titles ${typescript.compactTitles}, fitted at ${typescript.fittedAt?.worldPerPx}, unit ${parity.unit.toFixed(3)}, p95 ${parity.p95.toExponential(3)}, largest ${parity.largest.toExponential(3)}; farthest ${parity.farthest.map((f) => `${f.id} ${f.moved.toExponential(2)}`).join(", ")}`);
  expect(parity.p95, `${name}: p95 displacement`).toBeLessThanOrEqual(TIGHT_P95);
  expect(parity.largest, `${name}: largest displacement, farthest ${JSON.stringify(parity.farthest)}`).toBeLessThanOrEqual(TIGHT_LARGEST);
  for (const c of typescript.clusters) {
    const footprint = rust.clusterByDomain.get(c.domainId)!.footprint;
    expect(Math.abs(footprint - c.footprint) / parity.unit, `${name}: ${c.domainId} footprint`).toBeLessThanOrEqual(TIGHT_LARGEST);
  }
}

/**
 * Requests the `/sample` writer sent for the storefront sample at four English window sizes, with
 * title widths as Chromium measured them. Each frame keeps its request bytes (`*.request.bin`, what
 * Rust reads), the same request as JSON with Maps as entry arrays, and the TypeScript layout's
 * reply in Node, which the Rust goldens (`src-tauri/crates/map-layout/tests/golden_layout.rs`,
 * `the_sample_at_*`) compare against.
 */
const SAMPLE_FRAMES = ["en-1366x768", "en-1024x768", "en-1470x956", "en-768x1024"] as const;
const SAMPLE_FRAMES_DIR = join(ROOT, "tests/fixtures/flat-layout-sample-frames");

type Entries<T> = [string, T][];
interface SampleFrameFixture {
  request: Omit<FlatLayoutRequest, "frame" | "pins"> & {
    frame: { areaPx: { width: number; height: number }; titles: Entries<FlatGraphTitle>; compactTitles: Entries<FlatGraphTitle>; capDiscPx: number; hubPx: number };
    pins: null;
  };
  typescript: { positions: [string, number, number][] };
}

/** A dial model holding only what a layout request carries; labels are the ids. O(D + C + flows). */
function dialModelOfRequest(model: FlatLayoutWireModel): DialModel {
  const domainOf = new Map<string, string>();
  const domains = model.domains.map((d) => {
    for (const id of d.capabilityIds) domainOf.set(id, d.id);
    return { id: d.id, label: d.id, capabilityIds: [...d.capabilityIds], directElementIds: [...d.directElementIds], elementCount: d.directElementIds.length };
  });
  const capabilities = model.capabilities.map((c) => ({ id: c.id, label: c.id, domainId: domainOf.get(c.id) ?? "", elementIds: [...c.elementIds], needsAcross: 0, usedAcross: 0 }));
  const flows = model.flows.map((f) => ({ key: `${f.a}|${f.b}`, a: f.a, b: f.b, ab: f.total, ba: 0, total: f.total, relatesOnly: false }));
  return {
    projectId: model.projectId,
    projectLabel: model.projectId ?? "",
    domains,
    domainById: new Map(domains.map((d) => [d.id, d])),
    capabilityById: new Map(capabilities.map((c) => [c.id, c])),
    domainOf,
    capabilityOf: new Map(capabilities.map((c) => [c.id, c.domainId])),
    flows,
    flowByKey: new Map(flows.map((f) => [f.key, f])),
    capabilityDependencies: [...model.capabilityDependencies],
    capabilityRelates: [],
    orphanIds: [...model.orphanIds],
    dependents: new Map(),
  };
}

describe("the Rust layout places the /sample frames where the TypeScript layout does", () => {
  it.each(SAMPLE_FRAMES)("the storefront sample at %s", (name) => {
    const bytes = new Uint8Array(readFileSync(join(SAMPLE_FRAMES_DIR, `${name}.request.bin`)));
    const { request, typescript: stored } = JSON.parse(readFileSync(join(SAMPLE_FRAMES_DIR, `${name}.json`), "utf8")) as SampleFrameFixture;
    const f = request.frame;
    const frame: FlatGraphFrame = { areaPx: f.areaPx, titles: new Map(f.titles), compactTitles: new Map(f.compactTitles), capDiscPx: f.capDiscPx, hubPx: f.hubPx };
    const encoded = encodeFlatLayoutRequest({ ...request, frame });
    expect(encoded.bytes, `${name}: the JSON is the stored request`).toEqual(bytes);

    const typescript = layoutFlatGraph(dialModelOfRequest(request.model), request.order, request.tokens, null, frame);
    const kept = parityOf(typescript, { ...typescript, positions: new Map(stored.positions.map(([id, x, y]) => [id, { x, y }])) });
    expect(kept.p95, `${name}: the stored TypeScript reply the Rust golden reads is today's`).toBeLessThanOrEqual(TIGHT_P95);
    expect(kept.largest, `${name}: the stored TypeScript reply the Rust golden reads is today's`).toBeLessThanOrEqual(TIGHT_LARGEST);

    const reply = decodeFlatLayoutReply(askLayoutProgramSync(bytes), encoded.ids);
    expect(reply.outcome, "Rust answered with the seeded placement").toBe("settled");
    expectSamePicture(name, typescript, fromFlatLayoutReply(reply));
  });
});

describe("the Rust layout places today's inputs where the TypeScript layout does", () => {
  const repo = derivationModel(frozenVaultDerivation());

  it.each([
    ["this repository's vault at the desktop area", DESKTOP_AREA],
    ["this repository's vault at the phone area", PHONE_AREA],
  ] as const)("%s", (name, area) => {
    const { typescript, rust } = bothLayouts(repo, frameOf(repo, area), null);
    expectSamePicture(name, typescript, rust);
  });

  it("the storefront sample at the desktop area", () => {
    const model = storefrontModel();
    const { typescript, rust } = bothLayouts(model, frameOf(model, DESKTOP_AREA), null);
    expectSamePicture("storefront", typescript, rust);
  });

  it("a generated folder of 2,000 files at the desktop area", async () => {
    const model = await synthModel(2000);
    const { typescript, rust } = bothLayouts(model, frameOf(model, DESKTOP_AREA), null);
    expectSamePicture("synth 2,000", typescript, rust);
  });

  it("a pinned rebuild: one domain seeded after a capability joins it, then the unchanged refit", () => {
    const first = repo;
    const fullest = first.domains.toSorted((a, b) => b.capabilityIds.length - a.capabilityIds.length)[0]!;
    const derivation = frozenVaultDerivation();
    const added = "capability:parity-added-capability";
    const changed = modelOf(
      [...derivation.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.title ?? n.id })), { id: added, kind: "capability", label: "Added capability" }],
      [...derivation.edges.map((e) => ({ source: e.from, target: e.to, type: e.type })), { source: fullest.id, target: added, type: "contains" }],
    );
    const frame = frameOf(changed, DESKTOP_AREA);

    claimFlatGraphFolder("flat-layout-parity");
    settleFlatGraph(first, layoutFlatGraph(first, circularDomainOrder(first, null).order, TOKENS.layout, null, frameOf(first, DESKTOP_AREA)), "settled", FACE);
    const seeded = flatGraphPins(changed, FACE)!;
    expect(seeded.seeds.size, "adding a capability seeds its domain").toBe(1);
    const once = bothLayouts(changed, frame, seeded);
    expectSamePicture("pinned, seeded", once.typescript, once.rust);

    settleFlatGraph(changed, once.typescript, "settled", FACE);
    const refit = flatGraphPins(changed, FACE)!;
    expect(refit.fittedAt, "an unchanged rebuild refits at the remembered scales").toBeTruthy();
    const again = bothLayouts(changed, frame, refit);
    expectSamePicture("pinned, refit", again.typescript, again.rust);
  });
});
