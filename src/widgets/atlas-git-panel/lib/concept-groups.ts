import type { CommitConcept } from "./commit-documents";

/** The map's reading order, widest first; a kind not named here follows them in first-seen order. */
const KIND_ORDER = ["project", "domain", "capability", "element", "document"];

/** Past this many chips a mixed list reads as a wall, so it is shown under one heading per kind. */
export const CONCEPT_GROUP_THRESHOLD = 12;

export interface ConceptGroup {
  kind: string;
  concepts: CommitConcept[];
}

/**
 * The changed concepts under one heading per kind, in the map's order, each keeping the step's
 * order within it. Fewer than the threshold, or a single kind, stays one untitled group. O(n).
 */
export function groupConceptsByKind(concepts: readonly CommitConcept[]): ConceptGroup[] {
  const byKind = new Map<string, CommitConcept[]>();
  for (const concept of concepts) {
    const group = byKind.get(concept.kind);
    if (group) group.push(concept);
    else byKind.set(concept.kind, [concept]);
  }
  if (concepts.length <= CONCEPT_GROUP_THRESHOLD || byKind.size < 2) return [{ kind: "", concepts: [...concepts] }];
  const rank = (kind: string) => {
    const index = KIND_ORDER.indexOf(kind);
    return index === -1 ? KIND_ORDER.length : index;
  };
  return [...byKind.entries()]
    .map(([kind, members], seen) => ({ kind, concepts: members, seen }))
    .sort((a, b) => rank(a.kind) - rank(b.kind) || a.seen - b.seen)
    .map(({ kind, concepts: members }) => ({ kind, concepts: members }));
}
