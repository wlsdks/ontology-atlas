import type { CollectionFolder, CollectionItem, CollectionsFile } from '@/shared/contract/vault';

const LIBRARY_COLLECTIONS_SCHEMA = 'ontology-atlas/library-collections/v1' as const;
const LIBRARY_COLLECTIONS_MAX_BYTES = 1024 * 1024;

type LibraryCollectionTarget =
  | { kind: 'source' | 'wiki'; path: string }
  | { kind: 'ontology'; uid: string; lastKnownPath: string };

export interface LibraryCollectionFolder {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
  /** Optional, so generic collection folders stay compatible. */
  presentation?: 'constellation';
  /** The person's reason for collecting; absence means unknown. */
  purpose?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LibraryCollectionItem {
  id: string;
  folderId: string | null;
  order: number;
  label: string;
  target: LibraryCollectionTarget;
}

export interface LibraryCollections {
  schema: typeof LIBRARY_COLLECTIONS_SCHEMA;
  folders: LibraryCollectionFolder[];
  items: LibraryCollectionItem[];
}

/** What Rust told of the file (`src-tauri/crates/vault-records/src/collections.rs`). */
export type LibraryCollectionsReading =
  | { status: 'missing' | 'ready'; value: LibraryCollections }
  | { status: Exclude<CollectionsFile['kind'], 'absent' | 'blank' | 'ready'> };

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

export function emptyLibraryCollections(): LibraryCollections {
  return { schema: LIBRARY_COLLECTIONS_SCHEMA, folders: [], items: [] };
}

function exactPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.startsWith('/') || /^[a-zA-Z]:/.test(value) || value.includes('\\')) return false;
  if ([...value].some((character) => character.charCodeAt(0) < 0x20 || character.charCodeAt(0) === 0x7f)) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function targetKey(target: LibraryCollectionTarget): string {
  return target.kind === 'ontology' ? `ontology:${target.uid}` : `${target.kind}:${target.path}`;
}

function validInstant(value: unknown): value is string {
  return typeof value === 'string' && ISO_INSTANT_RE.test(value) && Number.isFinite(Date.parse(value));
}

function validate(value: unknown): LibraryCollections {
  if (!value || typeof value !== 'object') throw new Error('The collection file must contain an object.');
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.folders) || !Array.isArray(record.items)) throw new Error('Folders and items must be arrays.');
  const folders = record.folders as LibraryCollectionFolder[];
  const items = record.items as LibraryCollectionItem[];
  const folderIds = new Set<string>();
  for (const folder of folders) {
    if (!folder || !UUID_V4_RE.test(folder.id) || typeof folder.name !== 'string' || !folder.name.trim() || folder.name.length > 120 ||
      (folder.parentId !== null && !UUID_V4_RE.test(folder.parentId)) || !Number.isSafeInteger(folder.order) || folder.order < 0) {
      throw new Error('A collection folder is invalid.');
    }
    if (folder.presentation === 'constellation') {
      if (folder.parentId !== null || (folder.purpose !== undefined && (typeof folder.purpose !== 'string' || folder.purpose.length > 4000)) ||
        !validInstant(folder.createdAt) || !validInstant(folder.updatedAt)) {
        throw new Error('A constellation folder is invalid.');
      }
    } else if (folder.presentation !== undefined || folder.purpose !== undefined || folder.createdAt !== undefined || folder.updatedAt !== undefined) {
      throw new Error('Constellation metadata requires the constellation presentation.');
    }
    if (folderIds.has(folder.id)) throw new Error('Collection folder IDs must be unique.');
    folderIds.add(folder.id);
  }
  for (const folder of folders) if (folder.parentId !== null && !folderIds.has(folder.parentId)) throw new Error('A collection folder has a missing parent.');
  for (const folder of folders) assertFolderMoveIsAcyclic(folders, folder.id, folder.parentId);

  const itemIds = new Set<string>();
  const placements = new Set<string>();
  for (const item of items) {
    if (!item || !UUID_V4_RE.test(item.id) || (item.folderId !== null && !folderIds.has(item.folderId)) || typeof item.label !== 'string' ||
      !item.label.trim() || item.label.length > 240 || !Number.isSafeInteger(item.order) || item.order < 0 || !item.target || typeof item.target !== 'object') {
      throw new Error('A collection item is invalid.');
    }
    const target = item.target as LibraryCollectionTarget;
    if ((target.kind === 'source' || target.kind === 'wiki') ? !exactPath(target.path) :
      target.kind === 'ontology' ? (!UUID_V4_RE.test(target.uid) || !exactPath(target.lastKnownPath)) : true) {
      throw new Error('A collection target is invalid.');
    }
    if (itemIds.has(item.id)) throw new Error('Collection item IDs must be unique.');
    itemIds.add(item.id);
    const placement = `${item.folderId}\0${targetKey(target)}`;
    if (placements.has(placement)) throw new Error('This target is already saved in the folder.');
    placements.add(placement);
  }
  // A field this build does not know is another writer's, so a save carries it.
  return { ...record, schema: LIBRARY_COLLECTIONS_SCHEMA, folders, items };
}

function folderOf({ other, constellation, ...folder }: CollectionFolder): LibraryCollectionFolder {
  if (!constellation) return { ...other, ...folder };
  const { purpose, createdAt, updatedAt } = constellation;
  return { ...other, ...folder, presentation: 'constellation', ...(purpose === null ? {} : { purpose }), createdAt, updatedAt };
}

function itemOf({ other, target: { other: beside, ...target }, ...item }: CollectionItem): LibraryCollectionItem {
  return { ...other, ...item, target: { ...beside, ...target } };
}

/** The file as Rust told it. A field this build does not know stands in its entry, so a save carries it. */
export function libraryCollectionsOf({ folders, items, other }: Pick<Extract<CollectionsFile, { kind: 'ready' }>, 'folders' | 'items' | 'other'>): LibraryCollections {
  return { ...other, schema: LIBRARY_COLLECTIONS_SCHEMA, folders: folders.map(folderOf), items: items.map(itemOf) };
}

export function serializeLibraryCollections(value: LibraryCollections): string {
  const raw = `${JSON.stringify(validate(value), null, 2)}\n`;
  if (new TextEncoder().encode(raw).byteLength > LIBRARY_COLLECTIONS_MAX_BYTES) throw new Error('The collection file exceeds the 1 MiB limit.');
  return raw;
}

function isConstellationFolder(folder: LibraryCollectionFolder): boolean {
  return folder.presentation === 'constellation';
}

export function constellationFolders(value: LibraryCollections): LibraryCollectionFolder[] {
  return value.folders.filter(isConstellationFolder).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'en'));
}

export function collectionItems(value: LibraryCollections, folderId: string): LibraryCollectionItem[] {
  return value.items.filter((item) => item.folderId === folderId).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'en'));
}

function assertFolderMoveIsAcyclic(folders: readonly LibraryCollectionFolder[], folderId: string, parentId: string | null): void {
  if (folderId === parentId) throw new Error('A collection folder cannot contain itself.');
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  if (!byId.has(folderId)) throw new Error('The collection folder does not exist.');
  let cursor = parentId;
  const visited = new Set<string>();
  while (cursor !== null) {
    if (cursor === folderId) throw new Error('A collection folder cannot move into its descendant.');
    if (visited.has(cursor)) throw new Error('The collection folder hierarchy contains a cycle.');
    visited.add(cursor);
    const parent = byId.get(cursor);
    if (!parent) throw new Error('The destination collection folder does not exist.');
    cursor = parent.parentId;
  }
}

/** What one deletion took out of the file, and the row each entry stood in. */
export interface RemovedLibraryCollection {
  folders: readonly { at: number; entry: LibraryCollectionFolder }[];
  items: readonly { at: number; entry: LibraryCollectionItem }[];
}

export function removeLibraryCollectionFolder(
  value: LibraryCollections,
  folderId: string,
): { value: LibraryCollections; removed: RemovedLibraryCollection } {
  const gone = new Set([folderId]);
  for (let changed = true; changed;) {
    changed = false;
    for (const folder of value.folders) if (folder.parentId && gone.has(folder.parentId) && !gone.has(folder.id)) { gone.add(folder.id); changed = true; }
  }
  const isGone = (item: LibraryCollectionItem) => item.folderId !== null && gone.has(item.folderId);
  return {
    value: validate({ ...value, folders: value.folders.filter((folder) => !gone.has(folder.id)), items: value.items.filter((item) => !isGone(item)) }),
    removed: {
      folders: value.folders.flatMap((entry, at) => gone.has(entry.id) ? [{ at, entry }] : []),
      items: value.items.flatMap((entry, at) => isGone(entry) ? [{ at, entry }] : []),
    },
  };
}

function putBack<T>(current: readonly T[], removed: readonly { at: number; entry: T }[]): T[] {
  const next = [...current];
  for (const { at, entry } of removed) next.splice(at, 0, entry);
  return next;
}

/**
 * Puts a deletion back into the file as it is now: each entry returns to its row, and every other
 * entry keeps what it holds, so a file nothing else changed is the one before the deletion. A folder
 * that is there again already keeps what it holds now.
 */
export function restoreLibraryCollectionFolder(value: LibraryCollections, removed: RemovedLibraryCollection): LibraryCollections {
  const held = new Set(value.folders.map((folder) => folder.id));
  return validate({
    ...value,
    folders: putBack(value.folders, removed.folders.filter(({ entry }) => !held.has(entry.id))),
    items: putBack(value.items, removed.items.filter(({ entry }) => !held.has(entry.folderId ?? ''))),
  });
}

export function upsertConstellation(
  value: LibraryCollections,
  folder: LibraryCollectionFolder,
  items: readonly LibraryCollectionItem[],
): LibraryCollections {
  if (!isConstellationFolder(folder)) throw new Error('A saved constellation requires the constellation presentation.');
  if (items.some((item) => item.folderId !== folder.id || item.target.kind !== 'ontology')) {
    throw new Error('A saved constellation accepts only ontology members assigned to its folder.');
  }
  const folders = value.folders.some((current) => current.id === folder.id)
    ? value.folders.map((current) => current.id === folder.id ? folder : current)
    : [...value.folders, folder];
  return validate({
    ...value,
    folders,
    items: [...value.items.filter((item) => item.folderId !== folder.id), ...items],
  });
}
