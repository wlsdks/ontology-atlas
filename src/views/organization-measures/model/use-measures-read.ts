import { nativeOrganizationMeasures, type OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useFolderRead, type FolderRead } from '@/shared/lib/organization/use-folder-read';

export { todayStamp } from '@/shared/lib/organization/use-folder-read';

const NOTHING: OrganizationMeasures = { goals: [], goalsWithout: [] };



/**
 * The measures of the organization folder at `rootPath`: read when the folder opens and after its
 * files change. Outside the installed app nothing is read and the folder has no measures.
 */
export function useMeasuresRead(rootPath: string | null, folderStamp: unknown): FolderRead<OrganizationMeasures> {
  return useFolderRead(rootPath, folderStamp, nativeOrganizationMeasures, NOTHING);
}
