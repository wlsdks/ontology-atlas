import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ProjectFacts } from "@/shared/lib/open-vault/tree-facts-protocol";

/**
 * What Rust would answer about a project of a small fixture graph, for tests of the page that shows
 * it: every concept sits under one container at most and lists come in the order the fixture writes
 * them. The rules themselves are Rust's (`folder-answers`, `tree_facts/project_page.rs`).
 */
export function projectFactsDouble(nodes: readonly KnowledgeGraphNode[], edges: readonly KnowledgeGraphEdge[], project: string): ProjectFacts {
  const at = new Map(nodes.map((node, position) => [node.id, position]));
  const kindOf = (position: number) => nodes[position]!.kind;
  const inside = (position: number): number[] =>
    edges.filter((edge) => edge.type === "contains" && edge.from === nodes[position]!.id).map((edge) => at.get(edge.to)!);
  const under = (position: number): number[] => inside(position).flatMap((held) => [held, ...under(held)]);
  const elementsOf = (positions: readonly number[]) => positions.filter((position) => kindOf(position) === "element");
  const members = [...nodes.keys()].filter((position) => nodes[position]!.projectIds.includes(project));
  const memberIds = new Set(members.map((position) => nodes[position]!.id));
  const inProject = (edge: KnowledgeGraphEdge) => [edge.from, edge.to].filter((id) => memberIds.has(id)).length + ([edge.from, edge.to].includes(`project:${project}`) ? 1 : 0) === 2;
  const count = (kind: string) => members.filter((position) => kindOf(position) === kind).length;
  return {
    domains: count("domain"),
    capabilities: count("capability"),
    elements: count("element"),
    documents: count("document"),
    relations: edges.filter(inProject).length,
    composition: members
      .filter((position) => kindOf(position) === "domain")
      .map((concept) => {
        const held = under(concept).filter((position) => kindOf(position) === "capability");
        return {
          concept,
          capabilities: held.length,
          elements: elementsOf(under(concept)).length,
          held: held.map((capability) => {
            const direct = elementsOf(inside(capability));
            return { concept: capability, elements: elementsOf(under(capability)).length, ownElements: direct.length, direct };
          }),
          loose: elementsOf(inside(concept)),
        };
      })
      .sort((a, b) => b.capabilities + b.elements - (a.capabilities + a.elements)),
    unheld: [...nodes.keys()].filter((position) => nodes[position]!.projectIds.length === 0 && ["domain", "capability", "element"].includes(kindOf(position))),
  };
}
