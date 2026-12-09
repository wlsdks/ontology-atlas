import type { NewFolderHolds, NewFolderPlacedKind } from './use-new-folder';

/** What a line of the preview says about the files it names. */
export type FolderPreviewNote = 'template' | 'sources' | 'start' | 'examples' | 'emptyFolders' | 'guides' | 'wiki';

export interface FolderPreviewLine {
  paths: readonly string[];
  note: FolderPreviewNote;
}

/**
 * The top of the folder the starter writes (`writeVaultStarter`), one line per purpose: an
 * organization folder holds its shape file and `sources/`; an empty folder its starter concepts,
 * the guides a coding agent reads, and the wiki's page shape when it holds a wiki.
 */
export function folderPreview(kind: NewFolderPlacedKind, holds: NewFolderHolds): FolderPreviewLine[] {
  if (kind === 'organization') {
    return [
      { paths: ['organization/_template.md'], note: 'template' },
      { paths: ['sources/'], note: 'sources' },
    ];
  }
  const map = holds !== 'wiki';
  const wiki = holds !== 'map';
  return [
    ...(map ? [{ paths: ['README.md', 'project.md'], note: 'start' } as const] : []),
    { paths: ['domains/', 'capabilities/', 'elements/'], note: map ? 'examples' : 'emptyFolders' },
    { paths: ['AGENTS.md', 'CLAUDE.md', ...(map ? ['.claude/skills/'] : [])], note: 'guides' },
    ...(wiki ? [{ paths: ['wiki/_template.md'], note: 'wiki' } as const] : []),
    { paths: ['sources/'], note: 'sources' },
  ];
}
