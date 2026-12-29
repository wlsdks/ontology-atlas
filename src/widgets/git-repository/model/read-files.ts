import { folderMemory } from "./folder-memory";

/** The state in which a person read a file's lines, and when they landed: a list read before that says nothing about them. */
export interface ReadFile {
  stamp: string;
  landedAtMs: number;
}

interface ReadFiles {
  files: ReadonlyMap<string, ReadFile>;
  /** When the reading of a file ended. Lines that landed before that are still drawn for a moment, and nobody reads them anew. */
  endedAtMs: ReadonlyMap<string, number>;
  /** An act of the person moved the files, and no list was read since. */
  isMoved: boolean;
  /** Committed as they were read. One that changed while the commit was made stays in the list, and nobody read that. */
  committed: ReadonlySet<string>;
}

/**
 * The uncommitted files somebody has read, kept without their lines while the person is on another
 * screen: a commit takes a file as it was read, also when they come back to one that an agent changed.
 */
export const readFiles = folderMemory<ReadFiles>("git-read-files", { files: new Map(), endedAtMs: new Map(), isMoved: false, committed: new Set() });

/** Ends what was read of the files `isOver` names: thrown away, read anew or gone with a commit. */
export function forgetRead(vaultPath: string, isOver: (path: string) => boolean): void {
  const { files, endedAtMs } = readFiles.of(vaultPath);
  const over = [...files.keys()].filter(isOver);
  if (over.length === 0) return;
  const nowMs = Date.now();
  readFiles.change(vaultPath, {
    files: new Map([...files].filter(([path]) => !over.includes(path))),
    endedAtMs: new Map([...endedAtMs, ...over.map((path) => [path, nowMs] as const)]),
  });
}

/** A switch, a stash, a merge or a pull of the person writes files: what it changed did not change behind their back. */
export const tellFilesMoved = (vaultPath: string): void => readFiles.change(vaultPath, { isMoved: true });

export function tellCommitted(vaultPath: string, paths: Iterable<string>): void {
  readFiles.change(vaultPath, { committed: new Set([...readFiles.of(vaultPath).committed, ...paths]) });
}

/** With each new list: `stamps` are the states it shows. A file the act left alone stays read, and so does a committed one that is still listed. */
export function settleReadings(vaultPath: string, stamps: ReadonlyMap<string, string | null>): void {
  const { files, isMoved, committed } = readFiles.of(vaultPath);
  if (!isMoved && committed.size === 0) return;
  const left = [...committed].filter((path) => !stamps.has(path));
  forgetRead(vaultPath, (path) => left.includes(path) || (isMoved && stamps.get(path) !== files.get(path)?.stamp));
  readFiles.change(vaultPath, { isMoved: false, committed: new Set([...committed].filter((path) => stamps.has(path))) });
}
