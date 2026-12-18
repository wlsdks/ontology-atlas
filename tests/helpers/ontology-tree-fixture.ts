import type { KnowledgeGraphEdge, KnowledgeGraphNode, OntologyTreeBuildResult, OntologyTreeNode } from '@/entities/knowledge-graph';

/**
 * Nests fixture concepts by their `contains` edges, in the order the fixture writes them. The app's
 * index comes from Rust, which also orders it; a test of that order asks Rust.
 */
export function treeFixture(nodes: readonly KnowledgeGraphNode[], edges: readonly KnowledgeGraphEdge[]): OntologyTreeBuildResult {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const contains = edges.filter((edge) => edge.type === 'contains');
  const contained = new Set(contains.map((edge) => edge.to));
  const branch = (node: KnowledgeGraphNode, depth: number): OntologyTreeNode => ({
    node,
    depth,
    children: contains.filter((edge) => edge.from === node.id).map((edge) => branch(nodeById.get(edge.to)!, depth + 1)),
  });
  return { roots: nodes.filter((node) => !contained.has(node.id)).map((node) => branch(node, 0)) };
}
