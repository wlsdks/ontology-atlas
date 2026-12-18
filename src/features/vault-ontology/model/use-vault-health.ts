import { healthOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-graph';
import type { FolderHealthAnswer } from '@/shared/lib/open-vault/graph-protocol';
import { useFolderAnswer } from './use-folder-answer';

/**
 * The open folder's health, the six checks of MCP `query_ontology` health. `null` until Rust
 * answers; a save keeps the last answer until the next one, so a refresh never reads as an empty
 * folder. Nothing is asked while `isShown` is false.
 */
export function useVaultHealth(isShown = true): FolderHealthAnswer | null {
  return useFolderAnswer('health', healthOfOpenVault, isShown);
}
