/** A clear or its Undo under way in a folder, and how far it is. */
export interface ResetRun {
  act: 'clear' | 'undo';
  done: number;
  total: number;
}

/* By folder and outside the component: Settings can close and open again while the run goes on. */
const runs = new WeakMap<FileSystemDirectoryHandle, ResetRun>();
const listeners = new Set<() => void>();

export const readResetRun = (folder: FileSystemDirectoryHandle | null): ResetRun | null => (folder && runs.get(folder)) ?? null;

export function subscribeResetRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function set(folder: FileSystemDirectoryHandle, run: ResetRun | null): void {
  if (run) runs.set(folder, run);
  else runs.delete(folder);
  for (const listener of [...listeners]) listener();
}

/** Runs `work` as the folder's run; it calls `step` once each document is dealt with. */
export async function asResetRun<Outcome>(
  folder: FileSystemDirectoryHandle,
  act: ResetRun['act'],
  total: number,
  work: (step: () => void) => Promise<Outcome>,
): Promise<Outcome> {
  let done = 0;
  set(folder, { act, done, total });
  try {
    return await work(() => set(folder, { act, done: (done += 1), total }));
  } finally {
    set(folder, null);
  }
}
