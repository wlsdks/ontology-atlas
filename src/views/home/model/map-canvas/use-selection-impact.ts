import { useCallback, useMemo } from "react";

import { useFolderAnswerState } from "@/features/vault-ontology";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { dependentsInOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-graph";
import { impactOfDependents, type NeuralImpact } from "@/widgets/ontology-map";

const NO_DEPENDENTS: readonly string[][] = [];

/**
 * What a change to the selected concept reaches, for the map to spread through. `null` while Rust
 * is asked, so the map lights no dependent it does not know; a save keeps the last answer about the
 * same concept. A concept the folder has not, or no answer, reaches nothing.
 */
export function useSelectionImpact(selectedId: string | null): NeuralImpact | null {
  const ask = useCallback(
    async (at: OpenVaultIdentity) => (await dependentsInOpenVault(at, selectedId ?? "")) ?? NO_DEPENDENTS,
    [selectedId],
  );
  const { value: dependents, waiting } = useFolderAnswerState(selectedId === null ? null : `dependents ${selectedId}`, ask);
  return useMemo(
    () => (selectedId === null || waiting ? null : impactOfDependents(selectedId, dependents ?? NO_DEPENDENTS)),
    [dependents, selectedId, waiting],
  );
}
