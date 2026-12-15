/** The ontology's own kinds: domain, capability, element, and the `unknown` stub; not project or document. */
export const MEANINGFUL_ONTOLOGY_KINDS = [
  "domain",
  "capability",
  "element",
  "unknown",
] as const;

export type MeaningfulOntologyKind = (typeof MEANINGFUL_ONTOLOGY_KINDS)[number];
