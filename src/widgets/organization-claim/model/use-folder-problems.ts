import { useFolderRead } from '@/shared/lib/organization/use-folder-read';
import { nativeOrganizationOverview, type OrganizationOverview, type OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const NOTHING: OrganizationOverview = {
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands: [], unattached: [], sourcesUnread: [], problems: [], documentsRead: 0, documentsUnreadable: 0,
};

/** What reading the folder set aside, for a screen whose own answer carries no problem; empty until read. */
export function useFolderProblems(rootPath: string | null, folderStamp: unknown): readonly OrganizationProblem[] {
  return useFolderRead(rootPath, folderStamp, nativeOrganizationOverview, NOTHING).value?.problems ?? NOTHING.problems;
}
