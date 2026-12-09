import { starterScaffold } from '@/entities/vault-session';
import type { MapSummaryKind } from '@/shared/lib/vault-folder/map-summary/map-summary';
import type { OrganizationType } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { ORGANIZATION_TEMPLATE_PATH } from '@/shared/lib/vault-folder/organization-template';

import { newFolderShape, type NewFolderHolds, type NewFolderPlacedKind } from './use-new-folder';

/** What a row of the preview says about the files it names. */
export type FolderPreviewNote = 'template' | 'sources' | 'start' | 'examples' | 'emptyFolders' | 'guides' | 'wiki' | 'connection' | 'exampleSource';

export interface FolderPreviewRow {
  /** Vault-relative; a folder ends in `/`; the folder itself is ``. */
  path: string;
  /** What the row shows: its own name, or a folder chain such as `.claude/skills/`. */
  name: string;
  depth: 0 | 1 | 2;
  icon: 'folder' | 'file';
  /** Written by Create. The other rows are what comes later: a source the person adds, a folder the agent fills. */
  written: boolean;
  note: FolderPreviewNote | null;
  /** The concept a map draws from this row: a starter concept, or an organization type's documents. */
  holds: MapSummaryKind | OrganizationType | null;
}

/** The seven type folders in the order an organization folder lists them (`organization/_template.md`). */
export const ORGANIZATION_TYPE_FOLDERS: readonly { type: OrganizationType; folder: string }[] = [
  { type: 'unit', folder: 'units' },
  { type: 'role', folder: 'roles' },
  { type: 'system', folder: 'systems' },
  { type: 'work', folder: 'work' },
  { type: 'decision', folder: 'decisions' },
  { type: 'commitment', folder: 'commitments' },
  { type: 'goal', folder: 'goals' },
];

/** A source a person drops in, shown as an example of what `sources/` is for. */
const EXAMPLE_SOURCE_PATH = 'sources/kickoff.md';

const CONCEPT_HELD: Readonly<Record<string, MapSummaryKind>> = {
  'project.md': 'project',
  'domains/example-domain.md': 'domain',
  'capabilities/example-capability.md': 'capability',
  'elements/example-element.md': 'element',
};

const NOTES: Readonly<Record<string, FolderPreviewNote>> = {
  'README.md': 'start',
  'domains/': 'examples',
  'AGENTS.md': 'guides',
  'sources/': 'sources',
  'wiki/_template.md': 'wiki',
  [ORGANIZATION_TEMPLATE_PATH]: 'template',
  '.mcp.json': 'connection',
  [EXAMPLE_SOURCE_PATH]: 'exampleSource',
  [`organization/${ORGANIZATION_TYPE_FOLDERS[0].folder}/`]: 'emptyFolders',
};

interface Entry {
  path: string;
  written: boolean;
}

/** The scaffold's paths, folders ending in `/`, in the order the preview lists them, with what comes later. */
function previewEntries(kind: NewFolderPlacedKind, holds: NewFolderHolds): Entry[] {
  const scaffold = starterScaffold(newFolderShape(kind, holds));
  const written = (paths: readonly string[]) => paths.map((path) => ({ path, written: true }));
  const folders = written(scaffold.folders.map((folder) => `${folder}/`));
  if (kind === 'organization') {
    return [
      ...folders,
      { path: EXAMPLE_SOURCE_PATH, written: false },
      ...written(scaffold.guides),
      ...ORGANIZATION_TYPE_FOLDERS.map(({ folder }) => ({ path: `organization/${folder}/`, written: false })),
    ];
  }
  return [...written(scaffold.concepts), ...written(scaffold.guides), ...folders, ...written(scaffold.agentConfig)];
}

function topName(path: string): string {
  const slash = path.indexOf('/');
  return slash === -1 ? path : path.slice(0, slash + 1);
}

function row(path: string, name: string, depth: 1 | 2, written: boolean, emptyMap: boolean): FolderPreviewRow {
  const note = NOTES[path] ?? null;
  return {
    path,
    name,
    depth,
    icon: path.endsWith('/') ? 'folder' : 'file',
    written,
    note: note === 'examples' && emptyMap ? 'emptyFolders' : note,
    holds: CONCEPT_HELD[path] ?? ORGANIZATION_TYPE_FOLDERS.find(({ folder }) => path === `organization/${folder}/`)?.type ?? null,
  };
}

/**
 * The folder Create makes, as a tree two levels deep: each top-level name, then what it holds,
 * a folder holding only one folder drawn as one row (`.claude/skills/`). The written rows are
 * exactly the starter's scaffold; the rest is what a person or the agent adds later. O(n²) in the
 * scaffold's few dozen paths.
 */
export function folderPreviewRows(kind: NewFolderPlacedKind, holds: NewFolderHolds): FolderPreviewRow[] {
  const entries = previewEntries(kind, holds);
  const emptyMap = kind === 'empty' && holds === 'wiki';
  const rows: FolderPreviewRow[] = [{ path: '', name: '', depth: 0, icon: 'folder', written: true, note: null, holds: null }];
  const tops = [...new Set(entries.map((entry) => topName(entry.path)))];
  for (const top of tops) {
    const inside = entries.filter((entry) => entry.path !== top && entry.path.startsWith(top));
    if (!top.endsWith('/')) {
      rows.push(row(top, top, 1, true, emptyMap));
      continue;
    }
    const children = [...new Set(inside.map((entry) => topName(entry.path.slice(top.length))))];
    const writtenInside = (child: string) => inside.some((entry) => entry.written && entry.path.startsWith(top + child));
    const own = entries.find((entry) => entry.path === top);
    const topWritten = own?.written === true || inside.some((entry) => entry.written);
    if (children.length === 1 && children[0].endsWith('/')) {
      rows.push(row(top + children[0], top + children[0], 1, writtenInside(children[0]), emptyMap));
      continue;
    }
    rows.push(row(top, top, 1, topWritten, emptyMap));
    for (const child of children) rows.push(row(top + child, child, 2, writtenInside(child), emptyMap));
  }
  return rows;
}

/**
 * The paths a preview says Create writes: each written row with nothing written drawn under it,
 * so a folder stands only for itself or for everything beneath it. O(n²).
 */
export function writtenPreviewPaths(rows: readonly FolderPreviewRow[]): string[] {
  const written = rows.filter((candidate) => candidate.written && candidate.depth > 0);
  return written
    .filter((candidate) => !written.some((other) => other !== candidate && candidate.path.endsWith('/') && other.path.startsWith(candidate.path)))
    .map((candidate) => candidate.path);
}
