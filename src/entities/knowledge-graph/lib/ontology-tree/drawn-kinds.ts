import { MAP_CONCEPT_KINDS } from "@/shared/lib/vault-folder/vault-shape";

import type { KnowledgeGraphNode } from "../../model";

export function isCanonicalConcept(node: Pick<KnowledgeGraphNode, 'kind'>): boolean {
  return node.kind !== 'vault-readme';
}

/** What the map draws; a document is evidence, not a concept on the map. */
export function isMapConcept(node: Pick<KnowledgeGraphNode, 'kind'>): boolean {
  return MAP_CONCEPT_KINDS.has(node.kind);
}

/** What a list of concepts has a row for; a narrative note and the folder's readme are about concepts. */
export function isGraphDrawnKind(kind: string): boolean {
  return kind !== 'document' && kind !== 'vault-readme';
}
