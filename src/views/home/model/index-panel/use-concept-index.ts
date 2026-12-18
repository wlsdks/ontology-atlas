import { useCallback, useMemo, useState } from "react";
import { useLocale } from "use-intl";

import { isMapConcept, type KnowledgeProjectInsight } from "@/entities/knowledge-graph";
import { useFolderAnswer } from "@/features/vault-ontology";
import { createKeeper } from "@/shared/lib/identity/keep-if-equal";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { conceptIndexOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-tree-facts";
import { conceptIndexView, EMPTY_CONCEPT_INDEX, keepConceptIndex, type ConceptIndexView } from "../../lib/index-panel/concept-index-view";

/**
 * The map's index and counts, made by Rust from the folder it holds. `null` where the map has
 * concepts and Rust has not answered yet: while the folder is still being read, and until the first
 * answer. A folder the map draws nothing of needs none.
 */
export function useConceptIndex(insight: KnowledgeProjectInsight | null): ConceptIndexView | null {
  const locale = useLocale();
  const ask = useCallback(
    async (at: OpenVaultIdentity) => conceptIndexView(insight?.nodes ?? [], await conceptIndexOfOpenVault(at, locale)),
    [insight, locale],
  );
  const isEmpty = useMemo(() => !insight?.nodes.some(isMapConcept), [insight]);
  const answered = useFolderAnswer(isEmpty ? null : `concept-index ${locale}`, ask);
  const [keep] = useState(() => createKeeper(keepConceptIndex));
  return useMemo(() => {
    if (isEmpty) return EMPTY_CONCEPT_INDEX;
    return answered ? keep(answered) : null;
  }, [answered, isEmpty, keep]);
}
