import { landingForVaultShape, type DestinationShape } from '@/shared/config/destinations';
import { isNotedCodeFolder } from '@/shared/lib/vault-folder/project-vault-dir';

/** The screen a folder with no map opens on: as its documents say, or Work for code opened itself, which a person came to hand out tasks in; `null` keeps the map. */
export function landingOfFolder(folder: string | null, shape: DestinationShape | null | undefined) {
  const ofDocuments = landingForVaultShape(shape);
  if (ofDocuments !== null || folder === null || !shape || shape.map) return ofDocuments;
  return isNotedCodeFolder(folder) ? 'workStatus' : null;
}
