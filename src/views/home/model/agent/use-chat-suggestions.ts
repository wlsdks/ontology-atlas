import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { vaultChatSuggestions, type ChatSuggestion, type ChatSuggestionSourceState } from '@/features/acp-session';
import { useVaultHealth } from '@/features/vault-ontology';

/** `changedSource` is the map's own Git measurement, or null where not measured. */
export function useChatSuggestions(
  sourceState: ChatSuggestionSourceState = 'bound',
  changedSource: readonly string[] | null = null,
): ChatSuggestion[] {
  const health = useVaultHealth();
  const vault = useLocalVaultState('manifest');

  // The manifest's presence, not `status`, so rows do not vanish during the re-read after a save
  // (as in `use-vault-concept-facts`).
  const manifest = vault.manifest ?? null;

  return useMemo(
    () => vaultChatSuggestions(manifest?.docs ?? [], health, sourceState, changedSource),
    [changedSource, health, manifest, sourceState],
  );
}
