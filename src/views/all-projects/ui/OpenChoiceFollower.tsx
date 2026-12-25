import { useLocalVaultState } from '@/entities/vault-session';
import { useFollowOpenChoice } from '@/features/projects-folder';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** Mounted once by the shell: every screen reads one choice. */
export function OpenChoiceFollower() {
  const { handle, status } = useLocalVaultState('handle', 'status');
  useFollowOpenChoice(status === 'loaded' && handle ? getTauriVaultRootPath(handle) ?? null : null);
  return null;
}
