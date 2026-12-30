import type { TaskFolderBroughtBack, TaskFolderLetGone, TaskFolderTidied } from '@/shared/contract/task-folders';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import '@/shared/contract/task-folders';

/** What is done with a task's folder now, or why the last press on it did not end whole. */
export type FolderPress =
  | { is: 'tidies' }
  | { is: 'bringsBack' }
  | { is: 'letsGo' }
  /** The worktree is gone, and these files of it stayed on the disk. */
  | { is: 'leftOnDisk'; folder: string }
  | { is: 'filesHeld'; files: number }
  /** All of it is gone, and the disk kept the task on the list. */
  | { is: 'stillListed' }
  | { is: 'failed'; failure: unknown }
  /** Whether anything changed is not known. */
  | { is: 'unknown' };

export interface TaskFolders {
  subscribe: (listener: () => void) => () => void;
  read: () => ReadonlyMap<string, FolderPress>;
  /** Whether the folder is gone, with nothing of it left on the disk. */
  tidy: (task: string) => Promise<boolean>;
  bringBack: (task: string) => Promise<void>;
  /** Deletes what is left of a task whose folder was cleared away, its branch while that ends at the commit the person was told of. Whether it is off the list. */
  letGo: (task: string, branchTip: string | null) => Promise<boolean>;
  /** What was said of the last press is read. */
  forget: (task: string) => void;
}

/** Clears the folder of `task` away; `bringBack` makes it again, and after `letGo` nothing does. */
export const pressFolder = {
  tidy: (task: string) => offerAndPress('task_folder_tidy', { task }),
  bringBack: (task: string) => offerAndPress('task_folder_bring_back', { task }),
  letGo: (task: string, branchTip: string | null) => offerAndPress('task_folder_let_go', { task, branchTip }),
};
type Presses = typeof pressFolder;
type Answer = Awaited<ReturnType<Presses[keyof Presses]>>;

export const isUnderWay = (press: FolderPress | undefined): boolean => press?.is === 'tidies' || press?.is === 'bringsBack' || press?.is === 'letsGo';

const saidOf = (did: TaskFolderTidied | TaskFolderBroughtBack | TaskFolderLetGone): FolderPress | null => {
  if (did === 'whole') return null;
  if (did === 'still-listed') return { is: 'stillListed' };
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
export function createTaskFolders({ refresh, press }: { refresh: () => Promise<unknown>; press: { [Act in keyof Presses]: (...of: Parameters<Presses[Act]>) => Promise<Answer> } }): TaskFolders {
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
  const run = async (task: string, act: () => Promise<Answer>, meanwhile: FolderPress): Promise<FolderPress | null> => {
    if (isUnderWay(presses.get(task))) return meanwhile;
    say(task, meanwhile);
    let came: FolderPress | null = { is: 'unknown' };
    try {
      came = cameOf(await act());
    } finally {
      // The list tells of the folder first, so no frame shows the end of the press over the old state.
      await refresh().finally(() => say(task, came));
    }
    return came;
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => presses,
    tidy: async (task) => {
      const came = await run(task, () => press.tidy(task), { is: 'tidies' });
      return came === null;
    },
    bringBack: async (task) => void (await run(task, () => press.bringBack(task), { is: 'bringsBack' })),
    letGo: async (task, branchTip) => (await run(task, () => press.letGo(task, branchTip), { is: 'letsGo' })) === null,
    forget(task) {
      if (presses.has(task) && !isUnderWay(presses.get(task))) say(task, null);
    },
  };
}
