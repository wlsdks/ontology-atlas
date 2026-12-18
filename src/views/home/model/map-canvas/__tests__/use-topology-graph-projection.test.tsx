import type { KnowledgeProjectInsight } from "@/entities/knowledge-graph";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { deriveOntologyFromVault, type VaultDoc, type VaultManifest } from "@/entities/docs-vault";
import { derivationToInsight } from "@/features/vault-ontology/model/use-ontology-insight";
import { useTopologyGraphProjection } from "../use-topology-graph-projection";
const empty = new Set<string>();
const base = { projects: [], localGraphRoot: null, insight: { nodes: [], edges: [] } as unknown as KnowledgeProjectInsight, census: null, spotlightOn: false, recentNodeIds: empty, changedSlugs: empty, dustySlugs: empty,
  selectedProject: null, selectedOntologyNodeId: null, selectedSlug: "synth-cap-0", deeplinkSourceReady: true, projectsLoaded: true, realmSlug: "synth-domain-0", search: {} };
describe("synthetic map interaction projection", () => {
  it("resolves selected members and scope against the explicitly requested synthetic graph", () => {
    const { result } = renderHook(() => useTopologyGraphProjection({ ...base, search: { synth: "2000" } }));
    expect(result.current.canvasSelectedSlug).toBe("synth-cap-0");
    expect(result.current.canvasSelectedGraphNode?.kind).toBe("capability");
    expect(result.current.resolvedRealmSlug).toBe("synth-domain-0");
    expect(result.current.ontologyMapGraph.nodes.some(n => n.id === result.current.canvasSelectedSlug)).toBe(true);
  });
  it("rejects synthetic and unknown addresses outside their requested projection", () => {
    const normal = renderHook(() => useTopologyGraphProjection(base));
    expect(normal.result.current.canvasSelectedSlug).toBeNull();
    expect(normal.result.current.resolvedRealmSlug).toBeNull();
    normal.unmount();
    const missing = renderHook(() => useTopologyGraphProjection({ ...base, selectedSlug: "not-in-graph", realmSlug: "not-in-graph", search: { synth: "2000" } }));
    expect(missing.result.current.canvasSelectedSlug).toBeNull();
    expect(missing.result.current.resolvedRealmSlug).toBeNull();
  });
});

const DOMAINS = 4;
const CAPABILITIES = 6;
const doc = (slug: string, title: string, frontmatter: Record<string, unknown>, body = ""): VaultDoc => ({
  slug, path: `${slug}.md`, title, tags: [], frontmatter: { title, ...frontmatter }, updatedAt: body, linksOut: [],
});
const domains = Array.from({ length: DOMAINS }, (_, d) => `domains/d${d}`);
const capabilities = domains.flatMap((domain, d) => Array.from({ length: CAPABILITIES }, (_, c) => ({ slug: `capabilities/d${d}c${c}`, domain })));
const folder = (): VaultDoc[] => [
  doc("projects/shop", "Shop", { kind: "project", domains }),
  ...domains.map((slug) => doc(slug, slug, { kind: "domain" })),
  ...capabilities.map(({ slug, domain }, at) => doc(slug, slug, { kind: "capability", domain, depends_on: at > 0 ? [capabilities[at - 1]!.slug] : [] })),
];
const manifestOf = (docs: VaultDoc[]): VaultManifest => ({
  version: "1", generatedAt: "", docs, backlinkSources: {}, tags: {}, tree: { name: "vault", path: "", type: "dir" },
});
const insightOf = (docs: VaultDoc[]) => derivationToInsight(deriveOntologyFromVault(manifestOf(docs)), "en");
const replaced = (docs: VaultDoc[], at: number, change: (was: VaultDoc) => VaultDoc) => docs.map((one, i) => (i === at ? change(one) : one));

describe("the map graph across saves of one folder", () => {
  /** The projection of `docs`, then of each saved list, its changed and dusty sets made anew as Git answers. */
  function projecting(docs: VaultDoc[], dusty: readonly string[] = []) {
    const props = (insight: KnowledgeProjectInsight, stale: readonly string[]) => ({ ...base, selectedSlug: null, realmSlug: null, insight, changedSlugs: new Set<string>(), dustySlugs: new Set(stale) });
    const { result, rerender } = renderHook(useTopologyGraphProjection, { initialProps: props(insightOf(docs), dusty) });
    return { graph: () => result.current.ontologyMapGraph, save: (next: VaultDoc[], stale = dusty) => rerender(props(insightOf(next), stale)) };
  }

  it("fifty body edits give the same map nodes and edges arrays", () => {
    let docs = folder();
    const { graph, save } = projecting(docs, ["domain:d1"]);
    const { nodes, edges } = graph();
    expect(nodes).toHaveLength(1 + DOMAINS + DOMAINS * CAPABILITIES);
    const seen = new Set<unknown>([nodes, edges]);
    for (let edit = 0; edit < 50; edit += 1) {
      docs = replaced(docs, edit % docs.length, (was) => ({ ...was, updatedAt: `edit ${edit}`, summary: `Body ${edit}` } as VaultDoc));
      save(docs);
      seen.add(graph().nodes).add(graph().edges);
    }
    expect(seen.size).toBe(2);
  });

  it("one renamed concept gives one new node object and keeps the relations", () => {
    const docs = folder();
    const { graph, save } = projecting(docs);
    const before = graph();
    const at = 1 + DOMAINS + 3;
    save(replaced(docs, at, (was) => ({ ...was, title: "Refund an order", frontmatter: { ...was.frontmatter, title: "Refund an order" } })));
    const after = graph();
    const fresh = after.nodes.filter((node, i) => node !== before.nodes[i]);
    expect(fresh.map((node) => node.label)).toEqual(["Refund an order"]);
    expect(after.edges).toBe(before.edges);
  });

  it("a concept turned dusty is the one new node object", () => {
    const docs = folder();
    const { graph, save } = projecting(docs);
    const before = graph();
    save(docs, ["domain:d2"]);
    expect(graph().nodes.filter((node, i) => node !== before.nodes[i]).map((node) => [node.id, node.stale])).toEqual([["domain:d2", true]]);
  });

  it("a domain's badge waits for Rust's count, then changes that one node object", () => {
    const insight = insightOf(folder());
    const props = { ...base, selectedSlug: null, realmSlug: null, insight };
    const { result, rerender } = renderHook(useTopologyGraphProjection, { initialProps: { ...props, census: null as Parameters<typeof useTopologyGraphProjection>[0]["census"] } });
    const before = result.current.ontologyMapGraph;
    expect(before.nodes.find((node) => node.id === "domain:d1")!.descendantCount).toBe(0);
    rerender({ ...props, census: new Map([["domain:d1", { capabilityCount: CAPABILITIES, elementCount: 0, total: CAPABILITIES }]]) });
    const after = result.current.ontologyMapGraph;
    expect(after.nodes.filter((node, at) => node !== before.nodes[at]).map((node) => [node.id, node.descendantCount])).toEqual([["domain:d1", CAPABILITIES]]);
    expect(after.edges).toBe(before.edges);
  });

  it("another folder with the same concepts hands over its own lists", () => {
    const { graph, save } = projecting(folder());
    const before = graph();
    save(folder());
    expect(graph().nodes).toEqual(before.nodes);
    expect(graph().nodes).not.toBe(before.nodes);
  });
});
