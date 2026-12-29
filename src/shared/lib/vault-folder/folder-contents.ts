import type { FolderContents, FolderShape } from '../open-vault/open-vault-protocol';
import type { VaultMapSummary } from '../open-vault/tree-facts-protocol';

/** What a listed folder's row keeps of a read. */
export type RecordedFolderContents = Pick<FolderContents, 'docCount' | 'conceptCount' | 'organizationDocumentCount' | 'taughtJobCount' | 'taughtJobNames' | 'sourceCount' | 'folderKind'> & { mapSummary: VaultMapSummary };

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
  organizationDocumentCount: 0,
  taughtJobCount: 0,
  taughtJobNames: [],
  sourceCount: 0,
  folderKind: null,
  shape: { map: false, wiki: false, organization: false, organizationDocuments: false, sources: false },
};

/** Nothing for no folder, whose screens are the codebase's. */
export function contentsOfFolder(folder: CountedFolder | null | undefined): FolderContents {
  return folder?.contents ?? NOTHING;
}

/** Documents under `organization/` and no map: code and an organization never share a rail. */
export function isOrganizationFolder(folder: CountedFolder | null | undefined): boolean {
  return contentsOfFolder(folder).folderKind === 'fde';
}

/** Whether a document is an automation's file, which never carries `kind:`. */
export function isAutomationSlug(slug: string): boolean {
  return slug.startsWith('automations/');
}

/**
 * How many documents a folder holds when it is only notes: no concept, and none of the shapes a
 * screen reads. Such a folder is not empty, though the map has nothing to draw. 0 for any other.
 */
export function plainDocumentCount(folder: CountedFolder | null | undefined): number {
  const { docCount, conceptCount, shape } = contentsOfFolder(folder);
  return conceptCount === 0 && !shape.map && !shape.wiki && !shape.organization ? docCount : 0;
}
