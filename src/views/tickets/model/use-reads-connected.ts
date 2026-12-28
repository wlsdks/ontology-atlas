import { useLocalVaultState } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * Whether an agent that starts in `repository` finds Atlas's tools in a file there. `false` is no proof of the
 * contrary: a connection in an agent's own settings cannot be read. `null` while the files are being read.
 */
export function useReadsConnected(repository: string): boolean | null {
  const { handle, agentConfigStatus: files } = useLocalVaultState('handle', 'agentConfigStatus');
  // Only the open folder's own files are read, and an agent reads those of the folder it starts in.
  if (!handle || getTauriVaultRootPath(handle) !== repository) return false;
  if (!files) return null;
  return (files.mcpJson && files.mcpJsonValid !== false) || (files.codexConfig && files.codexConfigValid !== false);
}
