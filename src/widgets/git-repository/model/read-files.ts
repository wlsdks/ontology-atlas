import { folderMemory } from "./folder-memory";

/** The state in which a person read a file's lines, and when they landed: a list read before that says nothing about them. */
export interface ReadFile {
  stamp: string;
  landedAtMs: number;
}

/**
 * The uncommitted files somebody has read, kept without their lines while the person is on another
 * screen: a commit takes a file as it was read, also when they come back to one that an agent changed.
 */
export const readFiles = folderMemory<{ files: ReadonlyMap<string, ReadFile> }>("git-read-files", { files: new Map() });

/** Ends what was read of the files `isOver` names: committed, thrown away, gone or read anew. */
export function forgetRead(vaultPath: string, isOver: (path: string) => boolean): void {
  const { files } = readFiles.of(vaultPath);
  const kept = new Map([...files].filter(([path]) => !isOver(path)));
  if (kept.size < files.size) readFiles.change(vaultPath, { files: kept });
}
