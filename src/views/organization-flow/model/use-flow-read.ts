import { useFolderRead, type FolderRead } from '@/shared/lib/organization/use-folder-read';
import { nativeOrganizationFlow, type OrganizationFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const NOTHING: OrganizationFlow = { processes: [], withoutSteps: [] };

/**
 * The flow of every process of the organization folder at `rootPath`: read when the folder opens
 * and after its files change. Outside the installed app nothing is read and the folder has no process.
 */
export function useFlowRead(rootPath: string | null, folderStamp: unknown): FolderRead<OrganizationFlow> {
  return useFolderRead(rootPath, folderStamp, nativeOrganizationFlow, NOTHING);
}
