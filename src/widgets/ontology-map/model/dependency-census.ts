import {
  readContainmentTree,
  rollDirectedDomainFlows,
  rollDomainDependencies,
  type TreeInputEdge,
  type TreeInputNode,
} from "./containment-tree";

/** The folder's `depends_on` relations as the map's corner states them. */
export interface DependencyCensus {
  /** Every `depends_on` relation between two concepts on the map, each source and target once. */
  dependencies: number;
  /** Those whose two ends sit in different domains: the sum of `domain_matrix`'s rows. */
  betweenDomains: number;
  /** The directed domain pairs those join: `domain_matrix`'s row count. */
  directedPairs: number;
}

const MAP_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

const censusByEdges = new WeakMap<readonly TreeInputEdge[], { nodes: readonly unknown[]; census: DependencyCensus }>();

/**
 * Counts the folder's dependencies with the roll-up the Flat map draws from, so the corner's figures
 * and the resting lines agree. Kept per edge list, so a render reads it without a second pass. O(N + E).
 */
export function readDependencyCensus(
  nodes: readonly { id: string; label: string; kind: string }[],
  edges: readonly TreeInputEdge[],
): DependencyCensus {
  const hit = censusByEdges.get(edges);
  if (hit && hit.nodes === nodes) return hit.census;
  const treeNodes: TreeInputNode[] = [];
  for (const n of nodes) if (MAP_KINDS.has(n.kind)) treeNodes.push({ id: n.id, label: n.label, kind: n.kind as TreeInputNode["kind"] });
  const onMap = new Set(treeNodes.map((n) => n.id));
  const seen = new Set<string>();
  for (const e of edges) {
    if (e.kind === "contains" || e.relationType !== "depends_on" || !onMap.has(e.source) || !onMap.has(e.target)) continue;
    seen.add(`${e.source}\0${e.target}`);
  }
  const tree = readContainmentTree(treeNodes, edges);
  const flows = rollDirectedDomainFlows(rollDomainDependencies(tree, edges), []);
  let betweenDomains = 0;
  let directedPairs = 0;
  for (const f of flows) {
    betweenDomains += f.total;
    directedPairs += (f.ab > 0 ? 1 : 0) + (f.ba > 0 ? 1 : 0);
  }
  const census = { dependencies: seen.size, betweenDomains, directedPairs };
  censusByEdges.set(edges, { nodes, census });
  return census;
}
