import type { PaneFile } from "../model/pane-file";

export interface TreeFolder {
  /** From the top of the repository. */
  path: string;
  /** Below the folder that holds it: several names where each held only the next. */
  name: string;
  folders: TreeFolder[];
  files: PaneFile[];
  /** Files at any depth below it. */
  count: number;
}

export type TreeRow =
  | { kind: "folder"; folder: TreeFolder; depth: number; isOpen: boolean }
  | { kind: "file"; file: PaneFile; depth: number };

const byName = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** The files under their folders, folders first and both by name. A folder that holds one folder alone is one row with it. */
export function fileTree(files: readonly PaneFile[]): TreeFolder {
  const top: TreeFolder = { path: "", name: "", folders: [], files: [], count: 0 };
  const known = new Map<string, TreeFolder>([["", top]]);
  const folderAt = (path: string): TreeFolder => {
    const found = known.get(path);
    if (found) return found;
    const cut = path.lastIndexOf("/");
    const folder: TreeFolder = { path, name: path.slice(cut + 1), folders: [], files: [], count: 0 };
    known.set(path, folder);
    folderAt(path.slice(0, Math.max(0, cut))).folders.push(folder);
    return folder;
  };
  for (const file of files) folderAt(file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")))).files.push(file);
  return settled(top);
}

function settled(folder: TreeFolder): TreeFolder {
  const folders = folder.folders.map(settled).toSorted(byName);
  const only = folders[0];
  if (folder.path !== "" && folder.files.length === 0 && folders.length === 1 && only) return { ...only, name: `${folder.name}/${only.name}` };
  const files = folder.files.toSorted(byName);
  return { ...folder, folders, files, count: files.length + folders.reduce((sum, each) => sum + each.count, 0) };
}

/** Every file in the order the tree shows them, closed folders included. */
export function filesInOrder(folder: TreeFolder): PaneFile[] {
  return [...folder.folders.flatMap(filesInOrder), ...folder.files];
}

/** The rows on show: what stands in an open folder follows it. */
export function treeRows(top: TreeFolder, isOpen: (path: string) => boolean, depth = 0): TreeRow[] {
  return [
    ...top.folders.flatMap((folder): TreeRow[] => {
      const open = isOpen(folder.path);
      return [{ kind: "folder", folder, depth, isOpen: open }, ...(open ? treeRows(folder, isOpen, depth + 1) : [])];
    }),
    ...top.files.map((file): TreeRow => ({ kind: "file", file, depth })),
  ];
}

/** The folders of the tree that hold `path`, outermost first. */
export function foldersOver(top: TreeFolder, path: string): string[] {
  const next = top.folders.find((folder) => path.startsWith(`${folder.path}/`));
  return next ? [next.path, ...foldersOver(next, path)] : [];
}
