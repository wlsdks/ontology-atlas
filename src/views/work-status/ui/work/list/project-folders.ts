import { groupedBy } from '@/shared/lib/grouped-by';

/** A folder the person made to sort projects into: it is no folder on the disk. */
export interface ProjectFolder {
  id: string;
  name: string;
  /** By path, in its order, also those that are not open now. */
  projects: readonly string[];
}

/** Where the projects stand: those of no folder first, in `order`, then the folders. */
export interface Arrangement {
  /** Of every project; one in a folder keeps its place here for when it leaves. */
  order: readonly string[];
  folders: readonly ProjectFolder[];
}

/** In `folder`, or in none, right after the project `after`, or first. */
export interface Place {
  folder: string | null;
  after: string | null;
}

const KEY = 'project-folder:';
/** Of a folder's name in the line of the list, beside the paths of the projects. */
export const folderKey = (id: string): string => `${KEY}${id}`;
const folderIn = (key: string): string | null => (key.startsWith(KEY) ? key.slice(KEY.length) : null);

export const folderOf = (folders: readonly ProjectFolder[], path: string): ProjectFolder | null => folders.find(({ projects }) => projects.includes(path)) ?? null;

/** The place of `key` in `line`, which holds paths and folder keys: a project belongs to the folder whose name stands over it. */
export function placeIn(line: readonly string[], key: string): Place {
  const above = line.slice(0, line.indexOf(key));
  const folder = above.map(folderIn).findLast((id) => id !== null) ?? null;
  const last = above.at(-1);
  return { folder, after: last === undefined || folderIn(last) !== null ? null : last };
}

export function putProject({ order, folders }: Arrangement, path: string, { folder, after }: Place): Arrangement {
  const without = (paths: readonly string[]) => paths.filter((one) => one !== path);
  const into = (paths: readonly string[]) => {
    const others = without(paths);
    return others.toSpliced(after === null ? 0 : others.indexOf(after) + 1, 0, path);
  };
  return {
    order: folder === null ? into(order) : order,
    folders: folders.map((one) => ({ ...one, projects: one.id === folder ? into(one.projects) : without(one.projects) })),
  };
}

/** `projects` as they stand. One the person never moved stands after the others of no folder. O(projects × folders). */
export function arranged<Project extends { path: string }>(projects: readonly Project[], { order, folders }: Arrangement): { loose: Project[]; folders: { folder: ProjectFolder; projects: Project[] }[] } {
  const inOrder = (some: readonly Project[], paths: readonly string[]) => {
    const place = new Map(paths.map((path, index) => [path, index]));
    return some.toSorted((a, b) => (place.get(a.path) ?? paths.length) - (place.get(b.path) ?? paths.length));
  };
  const sorted = groupedBy(projects, ({ path }) => folderOf(folders, path)?.id ?? null);
  return {
    loose: inOrder(sorted.get(null) ?? [], order),
    folders: folders.map((folder) => ({ folder, projects: inOrder(sorted.get(folder.id) ?? [], folder.projects) })),
  };
}
