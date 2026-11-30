/**
 * Writes the goldens the Rust layout is compared against: for each case, the full input the
 * TypeScript Flat layout took (graph, area, title blocks, pins), the positions it settled at, and
 * a noise floor, the same layout run with every seed moved by 1/1024.
 *
 * Run: `pnpm exec vitest run --config src-tauri/crates/map-layout/tools/vitest.config.ts`
 */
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

async function dialModelOf(folder: string): Promise<DialModel> {
  const vault = new MemoryVault(readFolder(folder));
  const { manifest } = await buildLocalManifest(vault.root("vault"));
  const graph = buildSampleMapGraph(deriveOntologyFromVault(manifest), "en");
  const nodes: TreeInputNode[] = graph.nodes.filter((n) => DIAL_KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.label, kind: n.kind }));
  const edges: TreeInputEdge[] = graph.edges.map((e) => ({ source: e.source, target: e.target, kind: e.kind, relationType: e.relationType }));
  const tree = readContainmentTree(nodes, edges);
  const dependencies = rollDomainDependencies(tree, edges);
  return buildDialModel({
    tree, dependencies, flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, edges)),
    elementIds: nodes.filter((n) => n.kind === "element").map((n) => n.id), relates: rollRelatesCapabilityPairs(tree, edges), direct: directRelations(edges),
  });
}

type LayoutModule = { layoutFlatGraph: (model: DialModel, order: readonly string[], tokens: FlatGraphLayoutTokens, pins: null, frame: FlatGraphFrame) => FlatGraphLayout & { fittedAt?: unknown } };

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

function positionsBytes(ids: readonly string[], positions: ReadonlyMap<string, { x: number; y: number }>): Buffer {
  const out = Buffer.alloc(ids.length * 8);
  ids.forEach((id, k) => {
    const p = positions.get(id)!;
    out.writeFloatLE(p.x, k * 8);
    out.writeFloatLE(p.y, k * 8 + 4);
  });
  return out;
}

async function writeCase(name: string, folder: string): Promise<void> {
  const model = await dialModelOf(folder);
  const flat = resolveFlatGraphTokens((v) => cssValues().get(v) ?? "");
  const tokens = flat.layout;
  const title = { model, tokens: flat.paint, labels: LABELS, measureText, fontFamily: FACE };
  const frame: FlatGraphFrame = {
    areaPx: AREA_PX,
    titles: domainTitleBlocks(title),
    compactTitles: domainTitleBlocks(title, "name"),
    capDiscPx: flat.paint.capDiscMaxPx,
    hubPx: hubBlockReachPx({ model, tokens: flat.paint }),
  };
  const { order } = circularDomainOrder(model, null);

  const exact = await layoutModule(0);
  const cpuBefore = process.cpuUsage();
  const wallBefore = performance.now();
  const golden = exact.layoutFlatGraph(model, order, tokens, null, frame);
  const wallMs = performance.now() - wallBefore;
  const cpu = process.cpuUsage(cpuBefore);
  const shifted = await layoutModule(1 / 1024);
  const floor = shifted.layoutFlatGraph(model, order, tokens, null, frame);

  const ids = [...golden.positions.keys()];
  const capabilityIds = new Set(model.domains.flatMap((d) => d.capabilityIds));
  const titles = (blocks: FlatGraphFrame["titles"]) => [...blocks].map(([id, t]) => [id, t.halfWidthPx, t.topPx, t.bottomPx]);
  const input = {
    projectId: model.projectId,
    domains: model.domains.map((d) => ({ id: d.id, capabilityIds: d.capabilityIds, directElementIds: d.directElementIds })),
    capabilities: [...capabilityIds].map((id) => ({ id, elementIds: model.capabilityById.get(id)?.elementIds ?? [] })),
    flows: model.flows.map((f) => ({ a: f.a, b: f.b, total: f.total })),
    dependencies: model.capabilityDependencies.map((d) => ({ from: d.from, to: d.to, fromDomain: d.fromDomain, toDomain: d.toDomain })),
    orphanIds: model.orphanIds,
    order,
    tokens,
    frame: { areaPx: frame.areaPx, titles: titles(frame.titles), compactTitles: titles(frame.compactTitles!), capDiscPx: frame.capDiscPx, hubPx: frame.hubPx },
    pins: null,
    expected: { ids, compactTitles: golden.compactTitles, fittedAt: golden.fittedAt ?? null, domainDiscPx: flat.paint.domainDiscPx },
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

it("writes the goldens", async () => {
  await writeCase("repo-vault", join(REPO, "docs/ontology"));
  await withSynthVault(2000, (folder) => writeCase("synth-2000", folder));
  await withSynthVault(20000, (folder) => writeCase("synth-20000", folder));
});
