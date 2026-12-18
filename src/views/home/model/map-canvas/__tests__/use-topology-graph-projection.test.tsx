import type { KnowledgeProjectInsight } from "@/entities/knowledge-graph";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { heldMapGraph, type HeldMapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { deriveOntologyFromVault, type VaultDoc, type VaultManifest } from "@/entities/docs-vault";
import { derivationToInsight } from "@/features/vault-ontology/model/use-ontology-insight";
import { useTopologyGraphProjection } from "../use-topology-graph-projection";
const empty = new Set<string>();
const base = { projects: [], localGraphRoot: null, insight: { nodes: [], edges: [] } as unknown as KnowledgeProjectInsight, heldGraph: null, census: null, spotlightOn: false, recentNodeIds: empty, changedSlugs: empty, dustySlugs: empty,
  selectedProject: null, selectedOntologyNodeId: null, selectedSlug: "capability:d0c0", deeplinkSourceReady: true, projectsLoaded: true, realmSlug: "domain:d0" };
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

describe("what the map's address names", () => {
  it("is selected and scoped to when the folder holds it", () => {
    const { result } = renderHook(() => useTopologyGraphProjection({ ...base, insight: insightOf(folder()), selectedOntologyNodeId: "capability:d0c0" }));
    expect(result.current.canvasSelectedSlug).toBe("capability:d0c0");
    expect(result.current.canvasSelectedGraphNode?.kind).toBe("capability");
    expect(result.current.resolvedRealmSlug).toBe("domain:d0");
    expect(result.current.ontologyMapGraph.nodes.some((node) => node.id === result.current.canvasSelectedSlug)).toBe(true);
  });
  it("is nothing when the folder does not", () => {
    const empty = renderHook(() => useTopologyGraphProjection(base));
    expect(empty.result.current.canvasSelectedSlug).toBeNull();
    expect(empty.result.current.resolvedRealmSlug).toBeNull();
    empty.unmount();
    const missing = renderHook(() => useTopologyGraphProjection({ ...base, insight: insightOf(folder()), selectedSlug: "not-in-graph", realmSlug: "not-in-graph" }));
    expect(missing.result.current.canvasSelectedSlug).toBeNull();
    expect(missing.result.current.resolvedRealmSlug).toBeNull();
  });
});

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

  it("names the folder held for each list it draws, so Rust lays out what the screen shows", () => {
    const docs = folder();
    const held = (revision: number): HeldMapGraph => ({ openId: 7, revision, language: "en" });
    const props = (insight: KnowledgeProjectInsight, heldGraph: HeldMapGraph | null) => ({ ...base, selectedSlug: null, realmSlug: null, insight, heldGraph });
    const { result, rerender } = renderHook(useTopologyGraphProjection, { initialProps: props(insightOf(docs), null) });
    expect(heldMapGraph(result.current.ontologyMapGraph.nodes)).toBeNull();
    rerender(props(insightOf(docs), held(1)));
    expect(heldMapGraph(result.current.ontologyMapGraph.nodes)).toMatchObject({ openId: 7, revision: 1 });
  });

  it("another folder with the same concepts hands over its own lists", () => {
    const { graph, save } = projecting(folder());
    const before = graph();
    save(folder());
    expect(graph().nodes).toEqual(before.nodes);
    expect(graph().nodes).not.toBe(before.nodes);
  });
});
