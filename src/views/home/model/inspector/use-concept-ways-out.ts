import { useMemo } from "react";

import { useAskedMap } from "@/entities/vault-session";
import { useCodeRepository } from "@/features/harness-report";
import type { ConceptWaysOut } from "@/widgets/ontology-map";

interface ShownConcept {
  slug: string;
  kind: string;
  undocumented: boolean;
}

/**
 * Where the shown concept's panel leads: to its tickets, and for a capability to the Wiki's page of its code.
 * `null` for a kind that has neither, and where the app holds no folder (`isInApp`). The connected code folder is
 * read once for all concepts, and only while a panel is there.
 */
export function useConceptWaysOut(concept: ShownConcept | null, isInApp: boolean): ConceptWaysOut | null {
  const isAsked = isInApp && concept !== null;
  const { root, goneProject } = useCodeRepository(isAsked);
  const map = useAskedMap();
  const slug = concept && !concept.undocumented && (concept.kind === "capability" || concept.kind === "element") ? concept.slug : null;
  const hasWikiPage = concept?.kind === "capability" && goneProject === null;
  return useMemo(() => (isAsked && slug !== null ? { slug, hasWikiPage, repository: root, map } : null), [isAsked, slug, hasWikiPage, root, map]);
}
