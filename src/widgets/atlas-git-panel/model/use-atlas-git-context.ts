import { useMemo } from "react";

import { useLocalVaultState } from "@/entities/vault-session";
import { useOntologyInsight } from "@/features/vault-ontology";
import { computeOntologyChangeset, useChangeBaseline } from "@/entities/knowledge-graph";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/**
 * Vault path plus session changeset for the git destination: what changed since the app's own
 * baseline, shown where no repository can answer. The rail's badge counts what git has not recorded
 * (`use-uncommitted-count.ts`).
 */
export function useAtlasGitContext() {
  const localVault = useLocalVaultState("handle");
  const { insight } = useOntologyInsight();
  const changeBaseline = useChangeBaseline();

  const changeset = useMemo(
    () => computeOntologyChangeset(changeBaseline, insight?.nodes ?? [], insight?.edges ?? []),
    [changeBaseline, insight],
  );

  // Null without an app runtime; the destination then shows only the session changeset.
  const vaultPath = localVault.handle ? (getTauriVaultRootPath(localVault.handle) ?? null) : null;
  // Passed in rather than read by the widget, which would force tests to supply a provider.
  const graph = useMemo(
    () => (insight ? { nodes: insight.nodes, edges: insight.edges } : null),
    [insight],
  );
  return { vaultPath, changeset, graph };
}
