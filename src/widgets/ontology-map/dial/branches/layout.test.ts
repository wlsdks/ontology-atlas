import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "@/tests/helpers/map-model";
import { describe, expect, it } from "vitest";

import type { VaultOntologyDerivation } from "@/entities/docs-vault";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { branchDialOf } from "@/tests/helpers/radial-layouts";
import type { DialModel, DialScene } from "../dial-shapes";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";

const STOREFRONT_ONTOLOGY = await storefrontOntology();

const tokens = { pitch: 34, orphanPitch: 0.5, spiralC: 0.61, spiralK0: 4.5 };

const KINDS = new Set(["project", "domain", "capability", "element"]);
type Node = { id: string; kind: string; title?: string };
type Edge = { from: string; to: string; type: string };

function modelOf(nodes: readonly Node[], edges: readonly Edge[]): DialModel {
  const treeNodes: MapConcept[] = nodes
    .filter((n) => KINDS.has(n.kind))
    .map((n) => ({ id: n.id, label: n.title ?? n.id, kind: n.kind as MapConcept["kind"] }));
  const treeEdges: MapRelation[] = edges.map((e) => ({
    source: e.from,
    target: e.to,
    relationType: e.type,
  }));
  return mapModelOf(treeNodes, treeEdges);
}

function vaultGraph(d: VaultOntologyDerivation) {
  return { nodes: d.nodes as Node[], edges: d.edges as Edge[] };
}

function crafted(domains: number, capsOf: (i: number) => number, deps: readonly [number, number][]) {
  const nodes: Node[] = [{ id: "p", kind: "project" }];
  const edges: Edge[] = [];
  const dom = (i: number) => `d${String(i).padStart(2, "0")}`;
  for (let i = 0; i < domains; i += 1) {
    nodes.push({ id: dom(i), kind: "domain" });
    edges.push({ from: "p", to: dom(i), type: "contains" });
    for (let c = 0; c < capsOf(i); c += 1) {
      const cap = `${dom(i)}-c${String(c).padStart(3, "0")}`;
      nodes.push({ id: cap, kind: "capability" });
      edges.push({ from: dom(i), to: cap, type: "contains" });
      for (let e = 0; e < (c + i) % 3; e += 1) {
        nodes.push({ id: `${cap}-e${e}`, kind: "element" });
        edges.push({ from: cap, to: `${cap}-e${e}`, type: "contains" });
      }
    }
  }
  nodes.push({ id: `${dom(0)}-held`, kind: "element" });
  edges.push({ from: dom(0), to: `${dom(0)}-held`, type: "contains" });
  nodes.push({ id: "stray", kind: "element" });
  for (const [a, b] of deps) edges.push({ from: `${dom(a)}-c000`, to: `${dom(b)}-c000`, type: "depends_on" });
  return { nodes, edges };
}

function minItemDistance(scene: DialScene) {
  let min = Infinity;
  for (const c of scene.clusters) {
    for (let i = 0; i < c.items.length; i += 1) {
      for (let j = i + 1; j < c.items.length; j += 1) {
        min = Math.min(min, Math.hypot(c.items[i]!.x - c.items[j]!.x, c.items[i]!.y - c.items[j]!.y));
      }
    }
  }
  return min;
}

const storefront = vaultGraph(STOREFRONT_ONTOLOGY);
const dogfood = vaultGraph(frozenVaultDerivation());

describe("branch overview", () => {
  it("keeps implementation elements clear of capability faces in detail readers", () => {
    const model = modelOf(dogfood.nodes, dogfood.edges);
    const scene = branchDialOf(model, tokens);
    const nodes = [...scene.positions.entries()];
    const collisions = nodes.flatMap(([id, p], i) => nodes.slice(i + 1)
      .filter(([, q]) => Math.hypot(p.x - q.x, p.y - q.y) < 28)
      .map(([other]) => [id, other]));
    expect(collisions).toEqual([]);
  });

  it("keeps every real concept and separates member rows from the dependency corridor", () => {
    const model = modelOf(dogfood.nodes, dogfood.edges);
    const scene = branchDialOf(model, tokens);
    expect(scene.branches).toBe(true);
    expect(scene.rings).toHaveLength(0);
    const project = scene.positions.get(model.projectId!)!;
    expect(project.x).toBe((scene.extent.minX + scene.extent.maxX) / 2);
    expect(project.y).toBeLessThan(Math.min(...scene.clusters.flatMap((c) => c.items.map((it) => it.y))) - tokens.pitch * 2);
    expect([...scene.positions.keys()].sort()).toEqual(dogfood.nodes.filter((n) => KINDS.has(n.kind)).map((n) => n.id).sort());
    for (const c of scene.clusters) {
      for (const it of c.items) expect(Math.sign(it.x - c.chip.x)).toBe(Math.sign(c.chip.x));
      expect(minItemDistance(scene)).toBeGreaterThanOrEqual(tokens.pitch);
    }
  });

  it("retains branch shape and every position when one domain has two hundred capabilities", () => {
    const g = crafted(3, (i) => i === 0 ? 200 : 5, [[1, 0]]);
    const model = modelOf(g.nodes, g.edges);
    const scene = branchDialOf(model, tokens);
    expect(scene.branches).toBe(true);
    expect(scene.positions.size).toBe(g.nodes.length);
  });
});


describe("scalable branch overview", () => {
  it("aligns four-domain columns without pulling the lower-right group into its peer", () => {
    const graph = crafted(4, () => 8, []);
    const model = modelOf(graph.nodes, graph.edges);
    const scene = branchDialOf(model, tokens);
    expect(scene.clusters.map((c) => ({ id: c.domainId, chip: c.chip, first: { x: c.items[0]!.x, y: c.items[0]!.y } }))).toEqual([
      { id: "d00", chip: { x: -340, y: -289 }, first: { x: -612, y: -493 } },
      { id: "d01", chip: { x: -340, y: 289 }, first: { x: -612, y: 85 } },
      { id: "d02", chip: { x: 340, y: -238 }, first: { x: 612, y: -442 } },
      { id: "d03", chip: { x: 340, y: 340 }, first: { x: 612, y: 136 } },
    ]);
  });
  for (const [name, graph] of [["default storefront", storefront], ["twenty domains", crafted(20, () => 8, [[1, 0], [19, 0]])], ["fifty domains", crafted(50, () => 8, [[1, 0], [49, 0]])]] as const) {
    it(`${name}: preserves the branch grammar and every concept position`, () => {
      const model = modelOf(graph.nodes, graph.edges);
      const scene = branchDialOf(model, tokens);
      expect(scene.branches).toBe(true);
      expect(scene.rings).toEqual([]);
      expect([...scene.positions.keys()].sort()).toEqual(graph.nodes.map((n) => n.id).sort());
      expect(new Set([...scene.positions.values()].map((p) => `${p.x}:${p.y}`)).size).toBe(scene.positions.size);
      expect(scene.branchPreviewRows).toBe(model.domains.length > 12 ? 1 : 2);
      if (model.domains.length > 12) {
        expect(new Set(scene.clusters.map((c) => c.branchPair)).size).toBeGreaterThan(1);
        const w = scene.extent.maxX - scene.extent.minX;
        const h = scene.extent.maxY - scene.extent.minY;
        expect(Math.max(w / h, h / w)).toBeLessThan(3);
      }
    });
  }
});
