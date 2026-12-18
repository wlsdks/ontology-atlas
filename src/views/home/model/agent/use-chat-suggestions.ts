import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { vaultChatSuggestions, type ChatSuggestion, type ChatSuggestionSourceState } from '@/features/acp-session';
import { useVaultHealth } from '@/features/vault-ontology';

const NO_FOLDER = { checks: [], islands: [] };

/**
 * `changedSource` is the map's own Git measurement, or null where not measured. A save asks nothing
 * for a chat that is not `isShown`; it opens on the suggestions it had last.
 */
export function useChatSuggestions(
  sourceState: ChatSuggestionSourceState = 'bound',
  changedSource: readonly string[] | null = null,
  isShown = true,
): ChatSuggestion[] {
  const health = useVaultHealth(isShown);
  const vault = useLocalVaultState('manifest');

  // The manifest's presence, not `status`, so rows do not vanish during the re-read after a save
  // (as in `use-vault-concept-gaps`).
  const manifest = vault.manifest ?? null;

  return useMemo(
    () => {
      if (manifest === null) return vaultChatSuggestions([], NO_FOLDER, sourceState, changedSource);
      // Until the folder's health is known nothing is suggested, or a full folder would be offered a first build.
      return health === null ? [] : vaultChatSuggestions(manifest.docs, health, sourceState, changedSource);
    },
    [changedSource, health, manifest, sourceState],
  );
}
