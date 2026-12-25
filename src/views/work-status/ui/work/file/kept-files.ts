import type { LineRange, NumberedLine } from '../../../model/work/file-lines';
import type { TaskFile } from '../../../model/work/open-file';

export interface KeptFile extends TaskFile {
  /** The folds opened in it. */
  opened: readonly LineRange[];
}

/** By task, its last read file, in this page's memory alone: only a path and numbers, never a line of its text. */
function createKeptFiles() {
  let files: ReadonlyMap<string, KeptFile> = new Map();
  const tops = new Map<string, NumberedLine>();
  const listeners = new Set<() => void>();
  return {
    read: () => files,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    keep(task: string, file: TaskFile, opened?: readonly LineRange[]) {
      const held = files.get(task);
      const isSame = held?.path === file.path;
      if (!isSame) tops.delete(task);
      files = new Map(files).set(task, { ...file, opened: opened ?? (isSame ? held.opened : []) });
      for (const listener of listeners) listener();
    },
    topOf: (task: string): NumberedLine | null => tops.get(task) ?? null,
    keepTop: ({ before, after }: NumberedLine, task: string) => void tops.set(task, { before, after }),
  };
}

export const keptFiles = createKeptFiles();
