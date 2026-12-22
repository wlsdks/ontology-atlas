import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { compactOntologyDescription } from "@/shared/lib/concept-display/ontology-description";
import type { ProjectFacts } from "@/shared/lib/open-vault/tree-facts-protocol";

const DOMAIN_DEFINITION_MAX_CHARS = 240;

export interface DomainElement {
  id: string;
  title: string;
  /** The element's own document, where its code path is written; null when it has none. */
  docSlug: string | null;
}

export interface DomainCapability {
  id: string;
  title: string;
  /** The capability's own document, for "open the document"; null when it has none. */
  docSlug: string | null;
  /** Every element under the capability, nested ones included, as the census counts them. */
  elementCount: number;
  /**
   * The elements whose nearest capability is this one, so a capability nested in another counts its
   * elements once: the map weighs a cell by 1 + this, and the cells sum to the census.
   */
  ownElementCount: number;
  /** The elements the capability contains directly, degree descending, ties by title. */
  elements: DomainElement[];
}

export interface DomainCompositionRow {
  id: string;
  title: string;
  definition: string | null;
  capabilityCount: number;
  elementCount: number;
  total: number;
  /** Degree descending, ties by title; `id` makes each name a map deep link. */
  capabilities: DomainCapability[];
  /** Elements the domain contains directly, outside any capability. */
  looseElements: DomainElement[];
}

/** What one project holds, as its page counts and lists it. */
export interface ProjectHoldings {
  domains: number;
  capabilities: number;
  elements: number;
  documents: number;
  relations: number;
  composition: DomainCompositionRow[];
  /** Concepts the map draws and no project holds, so the counts above leave them out. */
  unheld: { id: string; title: string }[];
}

/** Rust's facts in the names of `nodes`, the list they were answered about. O(what the domains list). */
export function projectHoldings(nodes: readonly KnowledgeGraphNode[], facts: ProjectFacts): ProjectHoldings {
  const elementAt = (concept: number): DomainElement => {
    const node = nodes[concept]!;
    return { id: node.id, title: node.display ?? node.title, docSlug: ownDocumentOf(node) };
  };
  return {
    ...facts,
    unheld: facts.unheld.map(elementAt).map(({ id, title }) => ({ id, title })),
    composition: facts.composition.map((domain) => {
      const node = nodes[domain.concept]!;
      return {
        id: node.id,
        title: node.display ?? node.title,
        definition: compactOntologyDescription(node.summary, DOMAIN_DEFINITION_MAX_CHARS) ?? null,
        capabilityCount: domain.capabilities,
        elementCount: domain.elements,
        total: domain.capabilities + domain.elements,
        capabilities: domain.held.map((capability) => ({
          ...elementAt(capability.concept),
          elementCount: capability.elements,
          ownElementCount: capability.ownElements,
          elements: capability.direct.map(elementAt),
        })),
        looseElements: domain.loose.map(elementAt),
      };
    }),
  };
}

function ownDocumentOf(node: KnowledgeGraphNode): string | null {
  return node.hasOwnDocument === false ? null : (node.evidenceIds[0] ?? null);
}
