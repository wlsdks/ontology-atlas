import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import type { VaultManifest } from '@/entities/docs-vault';
import { computeVaultHealth, type VaultHealthResult } from '@/entities/knowledge-graph';

function useHealthManifest(): VaultManifest | null {
  const vault = useLocalVaultState('isReloadingSameVault', 'manifest', 'status');
  // A same-folder refresh keeps its manifest, or ACP would recommend bootstrap after a write;
  // the flag is false while switching folders, so another vault's health never leaks.
  const localManifestUsable = vault.status === 'loaded' || vault.isReloadingSameVault;

  return useMemo(
    () => (localManifestUsable && vault.manifest ? vault.manifest : null),
    [localManifestUsable, vault.manifest],
  );
}

/** Twin of MCP `query_ontology` health, computed from the open folder's manifest. */
export function useVaultHealth(): VaultHealthResult {
  const manifest = useHealthManifest();
  return useMemo(() => computeVaultHealth(manifest?.docs ?? []), [manifest]);
}
