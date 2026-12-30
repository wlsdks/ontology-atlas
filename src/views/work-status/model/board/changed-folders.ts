import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { LineSum } from '../work/changed-parts';

export interface ChangedFileLine {
  path: string;
  /** `null` where lines were not counted. */
  lines: LineSum | null;
  /** When it was written last, of a file not committed. */
  atMs: number | null;
}

export interface ChangedFolder {
  /** Two folders deep, past a `src` at the top; empty for files at the top itself. */
  name: string;
  files: number;
}

const DEPTH = 2;

function folderOf(path: string): string {
  const folders = path.split('/').slice(0, -1);
  return (folders[0] === 'src' ? folders.slice(1) : folders).slice(0, DEPTH).join('/');
}

/** Every file the work changed, once: those not committed yet, the newest first, and those its commits have. O(files log files). */
export function changedFilesOf({ files, removedFiles, committedFiles, onBase }: WorktreeActivity): ChangedFileLine[] {
  const known = new Map<string, ChangedFileLine>();
  for (const { path, changedAt } of files.toSorted((a, b) => (b.changedAt ?? 0) - (a.changedAt ?? 0))) known.set(path, { path, lines: null, atMs: changedAt === null ? null : changedAt * 1000 });
  for (const path of [...removedFiles, ...(onBase ? [] : committedFiles)]) if (!known.has(path)) known.set(path, { path, lines: null, atMs: null });
  return [...known.values()];
}

/** Where the files lie, most files first. O(paths + folders log folders). */
export function changedFoldersOf(paths: readonly string[]): ChangedFolder[] {
  const counts = new Map<string, number>();
  for (const path of paths) counts.set(folderOf(path), (counts.get(folderOf(path)) ?? 0) + 1);
  return [...counts].map(([name, files]) => ({ name, files })).sort((a, b) => b.files - a.files || (a.name < b.name ? -1 : 1));
}
