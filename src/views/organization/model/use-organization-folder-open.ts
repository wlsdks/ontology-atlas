import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';

/** What the open folder is to an organization screen. */
export type OrganizationFolderOpen = 'opening' | 'none' | 'organization' | 'codebase';

/**
 * Whether the folder open now is an organization folder, read per render from its files: a memo
 * keyed on the manifest would keep a switched-away folder alive (`vault-switch-release`).
 */
export function useOrganizationFolderOpen(): OrganizationFolderOpen {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('status', 'manifest');
  if (mode === 'no-folder') return 'none';
  if (mode === 'local' && (vault.status === 'opening' || vault.status === 'loading')) return 'opening';
  if (!vault.manifest) return mode === 'local' ? 'opening' : 'none';
  return isOrganizationFolder(vault.manifest.docs) ? 'organization' : 'codebase';
}
