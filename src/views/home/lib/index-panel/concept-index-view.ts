import type { DomainCensusRow, KnowledgeGraphNode, OntologyTreeNode } from "@/entities/knowledge-graph";
import type { ConceptIndex } from "@/shared/lib/open-vault/tree-facts-protocol";

/** The index as the panel draws it: Rust's rows as branches, and its counts by concept. */
export interface ConceptIndexView {
  /** The rows Rust listed, as it listed them. */
  rows: readonly OntologyTreeNode[];
  roots: OntologyTreeNode[];
  conceptCount: number;
  relationCount: number;
  domainCount: number;
  /** Every domain and project. */
  census: ReadonlyMap<string, DomainCensusRow>;
}

export const EMPTY_CONCEPT_INDEX: ConceptIndexView = {
  rows: [],
  roots: [],
  conceptCount: 0,
  relationCount: 0,
  domainCount: 0,
  census: new Map(),
};

/** `index` over `nodes`, the list it was answered about. O(rows). */
export function conceptIndexView(nodes: readonly KnowledgeGraphNode[], index: ConceptIndex): ConceptIndexView {
  const roots: OntologyTreeNode[] = [];
  const open: OntologyTreeNode[] = [];
  const rows = index.concepts.map((concept, row): OntologyTreeNode => {
    const depth = index.depths[row]!;
    const entry: OntologyTreeNode = { node: nodes[concept]!, depth, children: [] };
    open[depth] = entry;
    (depth === 0 ? roots : open[depth - 1]!.children).push(entry);
    return entry;
  });
  const census = new Map(
    index.holdings.map(({ concept, domains, capabilities, elements }) => [
      nodes[concept]!.id,
      { domainCount: domains, capabilityCount: capabilities, elementCount: elements, total: domains + capabilities + elements },
    ]),
  );
  return {
    rows,
    roots,
    conceptCount: index.map.concepts,
    relationCount: index.map.relations,
    domainCount: index.holdings.filter(({ concept }) => nodes[concept]!.kind === "domain").length,
    census,
  };
}

const sameCounts = (a: ConceptIndexView["census"], b: ConceptIndexView["census"]) =>
  a.size === b.size &&
  [...a].every(([id, row]) => {
    const other = b.get(id);
    return other !== undefined && other.domainCount === row.domainCount && other.capabilityCount === row.capabilityCount && other.elementCount === row.elementCount;
  });

/** `next` in the branches and counts of `previous` where a save changed none of them, so nothing keyed by them is made again. O(rows). */
export function keepConceptIndex(previous: ConceptIndexView, next: ConceptIndexView): ConceptIndexView {
  const sameRows =
    previous.rows.length === next.rows.length &&
    previous.rows.every((row, at) => row.node === next.rows[at]!.node && row.depth === next.rows[at]!.depth);
  const { rows, roots } = sameRows ? previous : next;
  const census = sameCounts(previous.census, next.census) ? previous.census : next.census;
  if (rows === previous.rows && census === previous.census && previous.relationCount === next.relationCount) return previous;
  return { ...next, rows, roots, census };
}
