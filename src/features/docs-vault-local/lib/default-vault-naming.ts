/**
 * Picks a collision-free vault folder name under `~/Ontology Atlas/` for "just start" from the
 * existing names; filesystem access belongs to `@/shared/lib/vault-folder/native-vault`.
 */

import type { VaultShape } from '@/shared/lib/vault-folder/vault-shape';

export const DEFAULT_VAULT_BASE_NAME = 'my-ontology';
/** A customer's organization is not the person's own ontology, so its folder is not named as one. */
export const ORGANIZATION_VAULT_BASE_NAME = 'customer-organization';

/** The name a new folder under the default parent starts from, by what the person chose it to hold. */
export function defaultVaultBaseName(chosen: Pick<VaultShape, 'map' | 'organization'> | null): string {
  return chosen?.organization && !chosen.map ? ORGANIZATION_VAULT_BASE_NAME : DEFAULT_VAULT_BASE_NAME;
}
/**
 * Not `~/Documents`: it is TCC-protected on macOS, so a first run would open a permission dialog.
 * Must match `default_vault_parent_dir` in `vault::location`
 * (`just-start-vault-location.contract.test.ts`).
 */
export const DEFAULT_VAULT_PARENT_LABEL = '~/Ontology Atlas';

/** Appends `-2`, `-3`, … on collision, so an existing vault is never overwritten. */
export function resolveUniqueVaultDirName(
  existingNames: readonly string[],
  baseName: string = DEFAULT_VAULT_BASE_NAME,
): string {
  if (!existingNames.includes(baseName)) return baseName;
  let suffix = 2;
  while (existingNames.includes(`${baseName}-${suffix}`)) {
    suffix += 1;
  }
  return `${baseName}-${suffix}`;
}

export function buildDefaultVaultDisplayPath(dirName: string): string {
  return `${DEFAULT_VAULT_PARENT_LABEL}/${dirName}`;
}
