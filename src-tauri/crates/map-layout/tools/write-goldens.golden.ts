/**
 * Writes the goldens the Rust layout is compared against: for each case, the full input the
 * TypeScript Flat layout took (graph, area, title blocks, pins), the positions it settled at, and
 * a noise floor, the same layout run with every seed moved by 1/1024.
 *
 * Run: `pnpm exec vitest run --config src-tauri/crates/map-layout/tools/vitest.config.ts`
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { it, vi } from "vitest";

import { generateScaleVault } from "../../../../scripts/perf/gen-scale-vault.mjs";
import { MemoryVault } from "../../../../tests/helpers/memory-vault";
import { deriveOntologyFromVault } from "../../../../src/entities/docs-vault/lib/derive-ontology-from-vault";
import { buildLocalManifest } from "../../../../src/entities/docs-vault/lib/local-manifest/build-local-manifest";
import { buildSampleMapGraph } from "../../../../src/views/sample-map/lib/sample-map-graph";
import { buildDialModel } from "../../../../src/widgets/ontology-map/dial/dial-model";
import type { DialLabels, DialModel } from "../../../../src/widgets/ontology-map/dial/dial-shapes";
import { circularDomainOrder } from "../../../../src/widgets/ontology-map/dial/order";
import type { FlatGraphFrame, FlatGraphLayout, FlatGraphLayoutTokens } from "../../../../src/widgets/ontology-map/flat-graph/flat-graph-shapes";
import type { RememberedPins } from "../../../../src/widgets/ontology-map/flat-graph/layout";
import { domainTitleBlocks, hubBlockReachPx } from "../../../../src/widgets/ontology-map/flat-graph/names/titles";
import { resolveFlatGraphTokens } from "../../../../src/widgets/ontology-map/flat-graph/tokens";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../../../../src/widgets/ontology-map/model/containment-tree";

const REPO = join(import.meta.dirname, "../../../..");
const GOLDENS = join(import.meta.dirname, "../tests/goldens");
const SEED_PATH = "../../../../src/widgets/ontology-map/flat-graph/seed";
const LAYOUT_PATH = "../../../../src/widgets/ontology-map/flat-graph/layout";
const SCENE_PATH = "../../../../src/widgets/ontology-map/flat-graph/scene";
const LAYOUT_SOURCES = ["layout.ts", "separate.ts", "seed.ts"].map((f) => `src/widgets/ontology-map/flat-graph/${f}`);
const AREA_PX = { width: 1400, height: 860 };
const FACE = "Pretendard Variable";
const DIAL_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);
const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities, ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
  reachNeeds: (n) => `needs ${n}`, reachNeededBy: (n) => `needed by ${n}`,
};

/** A text width without a canvas: 0.55 of the font size per UTF-16 unit, a stand-in the goldens store. */
function measureText(text: string, font: string): number {
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12);
  return text.length * px * 0.55;
}

function cssValues(): Map<string, string> {
  const values = new Map<string, string>();
  for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
    const css = readFileSync(join(REPO, file), "utf8");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
}

const FLAT = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");

function readFolder(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".md")) files[relative(root, path)] = readFileSync(path, "utf8");
    }
  };
  walk(root);
  return files;
}

interface Graph { nodes: TreeInputNode[]; edges: TreeInputEdge[] }

/** The model the map builds from a graph's dial kinds, through the app's own steps. */
function modelOf({ nodes, edges }: Graph): DialModel {
  const tree = readContainmentTree(nodes, edges);
  const dependencies = rollDomainDependencies(tree, edges);
  return buildDialModel({
    tree, dependencies, flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, edges)),
    elementIds: nodes.filter((n) => n.kind === "element").map((n) => n.id), relates: rollRelatesCapabilityPairs(tree, edges), direct: directRelations(edges),
  });
}

async function vaultModel(files: Record<string, string>): Promise<DialModel> {
  const vault = new MemoryVault(files);
  const { manifest } = await buildLocalManifest(vault.root("vault"));
  const graph = buildSampleMapGraph(deriveOntologyFromVault(manifest), "en");
  return modelOf({
    nodes: graph.nodes.filter((n) => DIAL_KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.label, kind: n.kind as TreeInputNode["kind"] })),
    edges: graph.edges.map((e) => ({ source: e.source, target: e.target, kind: e.kind, relationType: e.relationType })),
  });
}

/** A graph written by hand: nodes and the relations among them. */
class GraphBuilder {
  readonly nodes: TreeInputNode[] = [];
  readonly edges: TreeInputEdge[] = [];
  add(kind: TreeInputNode["kind"], id: string, label: string, parent: string | null = null): string {
    this.nodes.push({ id, label, kind });
    if (parent !== null) this.edges.push({ source: parent, target: id, kind: "contains", relationType: "contains" });
    return id;
  }
  depends(from: string, to: string): void {
    this.edges.push({ source: from, target: to, kind: "depends", relationType: "depends_on" });
  }
  graph(): Graph {
    return { nodes: this.nodes, edges: this.edges };
  }
}

function frameOf(model: DialModel, areaPx: { width: number; height: number }): FlatGraphFrame {
  const title = { model, tokens: FLAT.paint, labels: LABELS, measureText, fontFamily: FACE };
  return {
    areaPx,
    titles: domainTitleBlocks(title),
    compactTitles: domainTitleBlocks(title, "name"),
    capDiscPx: FLAT.paint.capDiscMaxPx,
    hubPx: hubBlockReachPx({ model, tokens: FLAT.paint }),
  };
}

type LayoutFn = (model: DialModel, order: readonly string[], tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null) => FlatGraphLayout & { fittedAt?: unknown };
type LayoutModule = { layoutFlatGraph: LayoutFn };
type SceneModule = typeof import("../../../../src/widgets/ontology-map/flat-graph/scene");

async function layoutModule(seedShift: number): Promise<LayoutModule> {
  vi.resetModules();
  vi.doUnmock(SEED_PATH);
  if (seedShift !== 0) {
    vi.doMock(SEED_PATH, async (importOriginal) => {
      const seed = await importOriginal<typeof import("../../../../src/widgets/ontology-map/flat-graph/seed")>();
      const seedUnit = (id: string) => (seed.seedUnit(id) + seedShift) % 1;
      return { ...seed, seedUnit, seedAngle: (id: string) => seedUnit(id) * Math.PI * 2 };
    });
  }
  return (await import(LAYOUT_PATH)) as LayoutModule;
}

/** The layout and the session's memory of it, from one module load: what a session pins. */
async function sessionModules(): Promise<{ layout: LayoutModule; scene: SceneModule }> {
  const layout = await layoutModule(0);
  return { layout, scene: (await import(SCENE_PATH)) as SceneModule };
}

function positionsBytes(ids: readonly string[], positions: ReadonlyMap<string, { x: number; y: number }>): Buffer {
  const out = Buffer.alloc(ids.length * 8);
  ids.forEach((id, k) => {
    const p = positions.get(id)!;
    out.writeFloatLE(p.x, k * 8);
    out.writeFloatLE(p.y, k * 8 + 4);
  });
  return out;
}

const points = (map: ReadonlyMap<string, { x: number; y: number }>) => [...map].map(([id, p]) => [id, p.x, p.y]);

function writtenAt(): string {
  execFileSync("git", ["diff", "--quiet", "HEAD", "--", ...LAYOUT_SOURCES], { cwd: REPO });
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
}

const WRITTEN_AT = writtenAt();

async function writeCase(name: string, model: DialModel, frame: FlatGraphFrame | null, pins: RememberedPins | null = null): Promise<void> {
  const tokens = FLAT.layout;
  const { order } = circularDomainOrder(model, null);

  const exact = await layoutModule(0);
  const cpuBefore = process.cpuUsage();
  const wallBefore = performance.now();
  const golden = exact.layoutFlatGraph(model, order, tokens, pins, frame);
  const wallMs = performance.now() - wallBefore;
  const cpu = process.cpuUsage(cpuBefore);
  const shifted = await layoutModule(1 / 1024);
  const floor = shifted.layoutFlatGraph(model, order, tokens, pins, frame);

  const ids = [...golden.positions.keys()];
  const capabilityIds = new Set(model.domains.flatMap((d) => d.capabilityIds));
  const titles = (blocks: FlatGraphFrame["titles"]) => [...blocks].map(([id, t]) => [id, t.halfWidthPx, t.topPx, t.bottomPx]);
  const input = {
    writtenAt: WRITTEN_AT,
    projectId: model.projectId,
    domains: model.domains.map((d) => ({ id: d.id, capabilityIds: d.capabilityIds, directElementIds: d.directElementIds })),
    capabilities: [...capabilityIds].map((id) => ({ id, elementIds: model.capabilityById.get(id)?.elementIds ?? [] })),
    flows: model.flows.map((f) => ({ a: f.a, b: f.b, total: f.total })),
    dependencies: model.capabilityDependencies.map((d) => ({ from: d.from, to: d.to, fromDomain: d.fromDomain, toDomain: d.toDomain })),
    orphanIds: model.orphanIds,
    order,
    tokens,
    frame: frame && { areaPx: frame.areaPx, titles: titles(frame.titles), compactTitles: titles(frame.compactTitles!), capDiscPx: frame.capDiscPx, hubPx: frame.hubPx },
    pins: pins && { positions: points(pins.positions), seeds: points(pins.seeds), compactTitles: pins.compactTitles, fittedAt: pins.fittedAt ?? null },
    expected: { ids, compactTitles: golden.compactTitles, fittedAt: golden.fittedAt ?? null, domainDiscPx: FLAT.paint.domainDiscPx },
  };
  writeFileSync(join(GOLDENS, `${name}.json`), `${JSON.stringify(input)}\n`);
  writeFileSync(join(GOLDENS, `${name}.golden.f32`), positionsBytes(ids, golden.positions));
  writeFileSync(join(GOLDENS, `${name}.floor.f32`), positionsBytes(ids, floor.positions));
  const timing = JSON.stringify({ case: name, nodes: ids.length, domains: model.domains.length, capabilities: capabilityIds.size, typescriptWallMs: Math.round(wallMs), typescriptCpuMs: Math.round((cpu.user + cpu.system) / 1000) });
  // Vitest holds a test's console output; a timings file is read after the run.
  if (process.env.MAP_LAYOUT_TIMINGS) appendFileSync(process.env.MAP_LAYOUT_TIMINGS, `${timing}\n`);
  else console.log(timing);
}

async function withSynthVault(files: number, run: (folder: string) => Promise<void>): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "map-layout-golden-"));
  try {
    generateScaleVault(folder, files, "all");
    await run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** One domain far past Barnes-Hut and the one-pass cut, beside a small partner it depends on. */
function wideDomainGraph(): Graph {
  const g = new GraphBuilder();
  const project = g.add("project", "project:wide", "Wide");
  const wide = g.add("domain", "domain:wide", "Everything at once", project);
  const side = g.add("domain", "domain:side", "Side", project);
  const wideCaps = Array.from({ length: 1500 }, (_, i) => g.add("capability", `capability:wide-${String(i).padStart(4, "0")}`, `Wide ${i}`, wide));
  const sideCaps = Array.from({ length: 24 }, (_, i) => g.add("capability", `capability:side-${String(i).padStart(2, "0")}`, `Side ${i}`, side));
  wideCaps.forEach((cap, i) => {
    if (i % 4 === 0) for (let e = 0; e <= i % 3; e += 1) g.add("element", `element:wide-${i}-${e}`, `Part ${i}.${e}`, cap);
    if (i % 5 === 0) g.depends(cap, wideCaps[(i * 7 + 3) % wideCaps.length]!);
    if (i % 50 === 0) g.depends(cap, sideCaps[(i / 50) % sideCaps.length]!);
  });
  sideCaps.forEach((cap, i) => {
    if (i % 3 === 0) g.depends(cap, sideCaps[(i + 5) % sideCaps.length]!);
  });
  for (let e = 0; e < 4; e += 1) g.add("element", `element:side-direct-${e}`, `Loose ${e}`, side);
  return g.graph();
}

/** 120 domains, so the domains' own separation runs the neighbour list. */
function manyDomainsGraph(): Graph {
  const g = new GraphBuilder();
  const project = g.add("project", "project:many", "Many");
  const caps: string[][] = [];
  for (let k = 0; k < 120; k += 1) {
    const domain = g.add("domain", `domain:d${String(k).padStart(3, "0")}`, `Domain ${k}`, project);
    caps.push(Array.from({ length: 2 + (k % 3) }, (_, i) => {
      const cap = g.add("capability", `capability:d${k}-c${i}`, `Capability ${k}.${i}`, domain);
      if ((k + i) % 4 === 0) g.add("element", `element:d${k}-c${i}-e`, `Element ${k}.${i}`, cap);
      return cap;
    }));
  }
  caps.forEach((list, k) => {
    if (k % 2 === 0) g.depends(list[0]!, caps[(k * 13 + 1) % caps.length]![0]!);
    if (k % 5 === 0) g.depends(list[1]!, caps[(k + 7) % caps.length]![1]!);
  });
  return g.graph();
}

/** No project; a domain holding only direct elements; capabilities and elements with no home. */
function noProjectGraph(): Graph {
  const g = new GraphBuilder();
  const caps: string[] = [];
  for (const [k, name] of ["alpha", "beta", "gamma", "delta", "epsilon"].entries()) {
    const domain = g.add("domain", `domain:${name}`, name[0]!.toUpperCase() + name.slice(1));
    for (let i = 0; i < 3 + k; i += 1) {
      const cap = g.add("capability", `capability:${name}-${i}`, `${name} ${i}`, domain);
      if (i % 2 === 0) g.add("element", `element:${name}-${i}`, `${name} part ${i}`, cap);
      caps.push(cap);
    }
  }
  const loose = g.add("domain", "domain:loose", "Loose parts");
  for (let e = 0; e < 6; e += 1) g.add("element", `element:loose-${e}`, `Loose ${e}`, loose);
  caps.forEach((cap, i) => {
    if (i % 3 === 0) g.depends(cap, caps[(i + 4) % caps.length]!);
  });
  for (let i = 0; i < 4; i += 1) g.add("capability", `capability:unplaced-${i}`, `Unplaced ${i}`);
  for (let i = 0; i < 3; i += 1) g.add("element", `element:unplaced-${i}`, `Stray ${i}`);
  return g.graph();
}

/**
 * Ids in Hangul, one fullwidth and one astral character: `Ａ` (U+FF21) sorts after `𝒜` (U+1D49C)
 * by UTF-16 units and before it by code point, so the two orders part inside one domain.
 */
function nonAsciiGraph(): Graph {
  const g = new GraphBuilder();
  const project = g.add("project", "project:아틀라스", "아틀라스");
  const map = g.add("domain", "domain:지도", "지도", project);
  const search = g.add("domain", "domain:검색", "검색", project);
  const signs = g.add("domain", "domain:기호-𝒜", "기호 𝒜", project);
  const mapCaps = ["지도-그리기", "지도-배치", "지도-이름", "Ａ-전각", "𝒜-수학", "map-ascii"].map((s) => g.add("capability", `capability:${s}`, s, map));
  const searchCaps = ["검색-색인", "검색-순위", "검색-문장"].map((s) => g.add("capability", `capability:${s}`, s, search));
  const signCaps = ["기호-𝒜𝒝", "기호-Ａ", "기호-가"].map((s) => g.add("capability", `capability:${s}`, s, signs));
  g.add("element", "element:지도-타일", "타일", mapCaps[0]!);
  g.add("element", "element:𝒜-조각", "𝒜 조각", mapCaps[4]!);
  g.add("element", "element:Ａ-조각", "Ａ 조각", mapCaps[3]!);
  g.add("element", "element:기호-직접", "직접", signs);
  g.depends(mapCaps[0]!, searchCaps[0]!);
  g.depends(searchCaps[1]!, signCaps[0]!);
  g.depends(mapCaps[4]!, mapCaps[3]!);
  g.add("capability", "capability:떠돌이", "떠돌이");
  return g.graph();
}

function zeroDomainsGraph(): Graph {
  const g = new GraphBuilder();
  g.add("project", "project:bare", "Bare");
  for (let i = 0; i < 3; i += 1) g.add("capability", `capability:homeless-${i}`, `Homeless ${i}`);
  for (let i = 0; i < 2; i += 1) g.add("element", `element:homeless-${i}`, `Stray ${i}`);
  return g.graph();
}

function oneEmptyDomainGraph(): Graph {
  const g = new GraphBuilder();
  const project = g.add("project", "project:start", "Start");
  g.add("domain", "domain:empty", "Empty", project);
  return g.graph();
}

/**
 * A session's sequence on this repository's vault: the first layout is remembered, a capability
 * joins one domain so that domain re-enters as a seed, the unchanged rebuild refits at the
 * remembered scales, and the same pins meet another area.
 */
async function writePinnedSequence(files: Record<string, string>): Promise<void> {
  const first = await vaultModel(files);
  const fullest = first.domains.toSorted((a, b) => b.capabilityIds.length - a.capabilityIds.length)[0]!;
  const added = "capabilities/golden-added-capability.md";
  const note = `---\nslug: capabilities/golden-added-capability\nkind: capability\ntitle: Added capability\ndomain: ${fullest.id.replace(/^domain:/, "domains/")}\nelements: []\n---\n\nA capability written after the first layout.\n`;
  const changed = await vaultModel({ ...files, [added]: note });

  const { layout, scene } = await sessionModules();
  scene.claimFlatGraphFolder("vault");
  const firstFrame = frameOf(first, AREA_PX);
  scene.settleFlatGraph(first, layout.layoutFlatGraph(first, circularDomainOrder(first, null).order, FLAT.layout, null, firstFrame), "settled", FACE);
  const seeded = scene.flatGraphPins(changed, FACE)!;
  if (seeded.seeds.size !== 1 || seeded.fittedAt) throw new Error(`adding ${added} should seed one domain`);
  const frame = frameOf(changed, AREA_PX);
  await writeCase("pinned-seeded", changed, frame, seeded);

  const again = await sessionModules();
  again.scene.claimFlatGraphFolder("vault");
  again.scene.settleFlatGraph(changed, again.layout.layoutFlatGraph(changed, circularDomainOrder(changed, null).order, FLAT.layout, seeded, frame), "settled", FACE);
  const unchanged = again.scene.flatGraphPins(changed, FACE)!;
  if (unchanged.seeds.size !== 0 || !unchanged.fittedAt) throw new Error("an unchanged rebuild should refit at the remembered scales");
  await writeCase("pinned-refit", changed, frame, unchanged);
  await writeCase("pinned-other-area", changed, frameOf(changed, { width: 1000, height: 900 }), unchanged);
}

it("writes the goldens", async () => {
  const repoFiles = readFolder(join(REPO, "docs/ontology"));
  const repo = await vaultModel(repoFiles);
  await writeCase("repo-vault", repo, frameOf(repo, AREA_PX));
  await withSynthVault(2000, async (folder) => {
    const model = await vaultModel(readFolder(folder));
    await writeCase("synth-2000", model, frameOf(model, AREA_PX));
  });
  await withSynthVault(20000, async (folder) => {
    const model = await vaultModel(readFolder(folder));
    await writeCase("synth-20000", model, frameOf(model, AREA_PX));
  });
  await writeCase("repo-vault-390x492", repo, frameOf(repo, { width: 390, height: 492 }));
  await writeCase("repo-vault-390x844", repo, frameOf(repo, { width: 390, height: 844 }));
  await writeCase("repo-vault-2600x700", repo, frameOf(repo, { width: 2600, height: 700 }));
  await writeCase("repo-vault-no-frame", repo, null);
  await writePinnedSequence(repoFiles);
  const wide = modelOf(wideDomainGraph());
  await writeCase("one-wide-domain", wide, frameOf(wide, AREA_PX));
  const many = modelOf(manyDomainsGraph());
  await writeCase("domains-120", many, frameOf(many, AREA_PX));
  const noProject = modelOf(noProjectGraph());
  await writeCase("no-project-orphans", noProject, frameOf(noProject, AREA_PX));
  const nonAscii = modelOf(nonAsciiGraph());
  await writeCase("non-ascii-ids", nonAscii, frameOf(nonAscii, AREA_PX));
  const zero = modelOf(zeroDomainsGraph());
  await writeCase("zero-domains", zero, frameOf(zero, AREA_PX));
  const empty = modelOf(oneEmptyDomainGraph());
  await writeCase("one-empty-domain", empty, frameOf(empty, AREA_PX));
});
