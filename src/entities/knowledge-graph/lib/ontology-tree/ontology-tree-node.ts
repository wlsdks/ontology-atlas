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
  domainCount: number;
  capabilityCount: number;
  elementCount: number;
  /** All three together, so a project's row and a domain's follow one rule. */
  total: number;
}
