import type { TaskFolderBroughtBack, TaskFolderTidied } from '@/shared/contract/task-folders';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import '@/shared/contract/task-folders';

/** What is done with a task's folder now, or why the last press on it did not end whole. */
export type FolderPress =
  | { is: 'tidies' }
  | { is: 'bringsBack' }
  /** The worktree is gone, and these files of it stayed on the disk. */
  | { is: 'leftOnDisk'; folder: string }
  | { is: 'filesHeld'; files: number }
  | { is: 'failed'; failure: unknown }
  /** Whether anything changed is not known. */
  | { is: 'unknown' };

export interface TaskFolders {
  subscribe: (listener: () => void) => () => void;
  read: () => ReadonlyMap<string, FolderPress>;
  tidy: (task: string) => Promise<void>;
  bringBack: (task: string) => Promise<void>;
  /** What was said of the last press is read. */
  forget: (task: string) => void;
}

/** Clears the folder of `task` away; `bringBack` makes it again. */
export const pressFolder = {
  tidy: (task: string) => offerAndPress('task_folder_tidy', { task }),
  bringBack: (task: string) => offerAndPress('task_folder_bring_back', { task }),
};
type Presses = typeof pressFolder;
type Answer = Awaited<ReturnType<Presses[keyof Presses]>>;

const isUnderWay = (press: FolderPress | undefined): boolean => press?.is === 'tidies' || press?.is === 'bringsBack';

const saidOf = (did: TaskFolderTidied | TaskFolderBroughtBack): FolderPress | null => {
  switch (did.kind) {
    case 'whole':
      return null;
    case 'left-on-disk':
      return { is: 'leftOnDisk', folder: did.folder };
    case 'files-held':
      return { is: 'filesHeld', files: did.files };
  }
};

/** The presses on the folders of tasks. They outlive the card and the screen, so a press that runs is told wherever the task is shown. */
export function createTaskFolders({ refresh, press }: { refresh: () => Promise<unknown>; press: { [Act in keyof Presses]: (task: string) => Promise<Answer> } }): TaskFolders {
  let presses: ReadonlyMap<string, FolderPress> = new Map();
  const listeners = new Set<() => void>();
  const say = (task: string, what: FolderPress | null) => {
    const next = new Map(presses);
    if (what === null) next.delete(task);
    else next.set(task, what);
    presses = next;
    for (const listener of listeners) listener();
  };
  const cameOf = (pressed: Answer): FolderPress | null => {
    if (pressed.kind === 'failed') return { is: 'failed', failure: pressed.failure };
    const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
    if (became === undefined || became.kind === 'unknown') return { is: 'unknown' };
    return became.kind === 'done' ? saidOf(became.did) : { is: 'failed', failure: became.failure };
  };
  const run = async (task: string, act: keyof Presses, meanwhile: FolderPress) => {
    if (isUnderWay(presses.get(task))) return;
    say(task, meanwhile);
    let came: FolderPress | null = { is: 'unknown' };
    try {
      came = cameOf(await press[act](task));
    } finally {
      // The list tells of the folder first, so no frame shows the end of the press over the old state.
      await refresh().catch(() => undefined);
      say(task, came);
    }
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => presses,
    tidy: (task) => run(task, 'tidy', { is: 'tidies' }),
    bringBack: (task) => run(task, 'bringBack', { is: 'bringsBack' }),
    forget(task) {
      if (presses.has(task) && !isUnderWay(presses.get(task))) say(task, null);
    },
  };
}
