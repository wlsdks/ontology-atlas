import type { KnowledgeGraphNode } from "../../model";

export interface OntologyTreeNode {
  node: KnowledgeGraphNode;
  depth: number;
  children: OntologyTreeNode[];
}

export interface OntologyTreeBuildResult {
  roots: OntologyTreeNode[];
}

/** What one domain or project holds, through any number of steps: the count every surface shows. */
export interface DomainCensusRow {
  capabilityCount: number;
  elementCount: number;
  total: number;
}
