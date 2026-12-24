import { sourceFolderOf, type LibrarySourceRow } from "@/entities/docs-vault";

/** What the Sources list writes beside a name to say where the file is. */
export interface SourceRowFolders {
  /** The folder below the one that holds every source, or null where it would say nothing. */
  folderOf: (row: LibrarySourceRow) => string | null;
  /** Another source has the same name, so only the folder tells the two apart. */
  isNameShared: (row: LibrarySourceRow) => boolean;
}

/** The folder names every path begins with. */
function commonFolder(folders: readonly (string | null)[]): string[] {
  const [first, ...rest] = folders.map((folder) => folder?.split("/") ?? []);
  if (!first) return [];
  let length = first.length;
  for (const other of rest) {
    let same = 0;
    while (same < length && other[same] === first[same]) same += 1;
    length = same;
  }
  return first.slice(0, length);
}

export function sourceRowFolders(rows: readonly LibrarySourceRow[]): SourceRowFolders {
  const depth = commonFolder(rows.map((row) => sourceFolderOf(row.path))).length;
  const counts = new Map<string, number>();
  for (const { name } of rows) counts.set(name, (counts.get(name) ?? 0) + 1);
  return {
    folderOf: (row) => sourceFolderOf(row.path)?.split("/").slice(depth).join("/") || null,
    isNameShared: (row) => counts.get(row.name)! > 1,
  };
}
