import type { FolderContents, FolderShape } from '../open-vault/open-vault-protocol';
import type { VaultMapSummary } from '../open-vault/tree-facts-protocol';

/** What a listed folder's row keeps of a read. */
export type RecordedFolderContents = Pick<FolderContents, 'docCount' | 'conceptCount' | 'folderKind'> & { mapSummary: VaultMapSummary };

/**
 * What the open folder holds, as Rust counts it with every revision of its rows: the rail, the
 * landing and the settings row ask it at once, and a stored preference could disagree with files a
 * teammate pulled (`local-first.md`).
 */

/** The parts a starter writes into a new folder. */
export type StarterShape = Pick<FolderShape, 'map' | 'wiki' | 'organization'>;

interface CountedFolder {
  contents?: FolderContents;
}

const NOTHING: FolderContents = {
  docCount: 0,
  conceptCount: 0,
  folderKind: null,
  shape: { map: false, wiki: false, organization: false, organizationDocuments: false },
};

/** Nothing for no folder, whose screens are the codebase's. */
export function contentsOfFolder(folder: CountedFolder | null | undefined): FolderContents {
  return folder?.contents ?? NOTHING;
}

/** Documents under `organization/` and no map: code and an organization never share a rail. */
export function isOrganizationFolder(folder: CountedFolder | null | undefined): boolean {
  return contentsOfFolder(folder).folderKind === 'fde';
}
