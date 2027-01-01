import { landingForVaultShape } from '@/shared/config/destinations';
import { isCodeWithoutMap } from '@/shared/lib/vault-folder/project-vault-dir';

/** The screen a folder with no map opens on: as its documents say, or Work for code opened itself, which a person came to hand out tasks in; `null` keeps the map. */
export function landingOfFolder(folder: string | null, shape: Parameters<typeof landingForVaultShape>[0]) {
  const ofDocuments = landingForVaultShape(shape);
  if (ofDocuments !== null || folder === null || !shape) return ofDocuments;
  return isCodeWithoutMap(folder) ? 'workStatus' : null;
}
