import type { VaultOntologyDerivation } from "@/entities/docs-vault";

import frozenVault from "./dogfood-graph.json";

/**
 * The repository's own vault as `deriveOntologyFromVault` read it from `docs/ontology/` at f5c3ac3311,
 * frozen in `dogfood-graph.json` with summaries dropped. Map tests that need a realistic graph read this
 * instead of the generated dogfood manifest, so their verdicts move with code only, never with an edit to
 * the product's documentation. Each call returns a fresh derivation a test may change.
 */
export function frozenVaultDerivation(): VaultOntologyDerivation {
  return {
    nodes: frozenVault.nodes.map((n) => ({ ...n, source: "frontmatter" })),
    edges: frozenVault.edges.map((e) => ({
      ...e,
      id: `${e.from}--${e.type}-->|${e.to}`,
      type: e.type as VaultOntologyDerivation["edges"][number]["type"],
      source: "frontmatter",
      sourceSlug: "",
    })),
    sourceConceptCount: frozenVault.nodes.length,
    sourceKindCounts: {},
    warnings: [],
  };
}
