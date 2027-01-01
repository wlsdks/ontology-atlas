import { keptList, isPaths } from '@/shared/lib/preferences/preference-storage/kept-list';
import { readStoredJson, readStoredText, removeStoredText, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

/** A folder the person made to sort projects into: it is no folder on the disk. */
export interface ProjectFolder {
  id: string;
  name: string;
  /** By path, in its order, also those that are not open now. */
  projects: readonly string[];
}

const KEY = 'project-folder:';
/** Of a folder's name in the line of the list, beside the paths of the projects. */
export const folderKey = (id: string): string => `${KEY}${id}`;
export const idIn = (key: string): string => key.slice(KEY.length);

const isFolder = (kept: unknown): kept is ProjectFolder => {
  if (typeof kept !== 'object' || kept === null) return false;
  const { id, name, projects } = kept as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string' && isPaths(projects);
};
const areFolders = (kept: unknown): kept is readonly ProjectFolder[] => Array.isArray(kept) && kept.every(isFolder);

const FOLDERS = 'atlas.feature.listFolders.folders';
const FOLDED = 'atlas.feature.listFolders.folded';
export const projectFolders = keptList(FOLDERS, areFolders);
/** The folders whose projects are folded away under their name, by id. */
export const foldedFolders = keptList(FOLDED, isPaths);

const FORMER_FOLDERS = 'work-list-project-folders';
/** The folded projects of the list, which the folded folders stood among. */
const LIST_FOLDED = 'work-list-folded';

/**
 * The folders stood under the list's own keys before the feature had a folder of its own. An older build opened since
 * may have made more there: those come beside the ones kept here, and a project stays in the folder it has here.
 */
export function moveFormerFolders(): void {
  const former = readStoredJson(FORMER_FOLDERS);
  if (areFolders(former)) {
    const kept = readStoredJson(FOLDERS);
    const own = areFolders(kept) ? kept : [];
    const placed = new Set(own.flatMap(({ projects }) => projects));
    const more = former.filter(({ id }) => !own.some((folder) => folder.id === id)).map((folder) => ({ ...folder, projects: folder.projects.filter((path) => !placed.has(path)) }));
    if (!writeStoredJson(FOLDERS, [...own, ...more])) return;
  }
  if (readStoredText(FORMER_FOLDERS) !== null) removeStoredText(FORMER_FOLDERS);
  const folded = readStoredJson(LIST_FOLDED);
  if (!isPaths(folded) || !folded.some((key) => key.startsWith(KEY))) return;
  const kept = readStoredJson(FOLDED);
  const ids = new Set([...(isPaths(kept) ? kept : []), ...folded.filter((key) => key.startsWith(KEY)).map(idIn)]);
  if (writeStoredJson(FOLDED, [...ids])) writeStoredJson(LIST_FOLDED, folded.filter((key) => !key.startsWith(KEY)));
}

// Here, not in a component: every reader imports this module, so no first render shows a list without them.
moveFormerFolders();

/** `folders` with `path` in the one of `id`, after `after` or first, and in no other. */
export function putIn(folders: readonly ProjectFolder[], path: string, id: string | null, after: string | null): readonly ProjectFolder[] {
  return folders.map((folder) => {
    const others = folder.projects.filter((one) => one !== path);
    return { ...folder, projects: folder.id === id ? others.toSpliced(after === null ? 0 : others.indexOf(after) + 1, 0, path) : others };
  });
}
