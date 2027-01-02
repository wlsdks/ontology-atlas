import { sleep } from '@/shared/lib/scheduling/sleep';
import type { StartedTask, StartedWorkLink, StartedWorkRefusal, Told } from '@/shared/lib/started-work/started-work-link';

import { without } from './set-without';
import type { TaskFolders } from './task-folders';
import { isOpen } from './task-terminals';

/** How a task was deleted: the newest commit of its branch as the person was told of it, or `null` where the branch is not deleted. */
export interface RemovedTask {
  branchTip: string | null;
  leavesBranch: boolean;
}

/** `changed`: more would go by now than the person was told of, so nothing went. */
export type Removal = 'gone' | 'stays' | 'changed';

/** Long enough to read the line that stands in a removed task's place and to change one's mind. */
export const PUT_BACK_WITHIN_MS = 10_000;

/** What of the desk taking a task off its list reads and changes. */
export interface OffListState {
  /** When a task was taken off the list, by task. Its kept line went then; Rust forgets the task once it can no longer be put back. */
  takenOffAtMs: Readonly<Record<string, number>>;
  /** Of those, the tasks removed with their worktree: whether the branch goes too once they can no longer be put back. */
  removed: Readonly<Record<string, RemovedTask>>;
  /** Of those off the list, the tasks that nothing puts back any more. */
  going: ReadonlySet<string>;
  /** Tasks that stand on the list again, as the last step of deleting them was refused. */
  notDeleted: ReadonlySet<string>;
  /** Tasks on their way out, whose agent is being ended or whose folder is being cleared. */
  removing: ReadonlySet<string>;
  open: string | null;
  refusal: { task: string; why: StartedWorkRefusal } | null;
}

export interface OffListParts {
  link: Pick<StartedWorkLink, 'setAside' | 'putBack' | 'takeOff'>;
  /** What stands of a removed task between its press and its end. */
  folders: Pick<TaskFolders, 'tidy' | 'bringBack' | 'letGo'>;
  now: () => number;
  read: () => OffListState;
  set: (next: Partial<OffListState>) => void;
  taskOf: (id: string) => StartedTask | undefined;
  refresh: () => Promise<unknown>;
  endTask: (id: string) => Promise<void>;
  /** What stands in the middle once a task is opened. */
  opens: (id: string) => Partial<OffListState>;
  /** What stands in the middle once the row of a task goes. */
  leaves: (id: string) => Partial<OffListState>;
  /** The task is off the list for good, and what else was kept for it can go. */
  onForgotten: (task: string) => void;
}

/** Taking a task off the list, deleting it with its folder, and the way back while there is one. */
export function createOffTheList({ link, folders, now, read, set, taskOf, refresh, endTask, opens, leaves, onForgotten }: OffListParts) {
  /** One press after another, so a task put back at once does not lose its line to the press before. */
  let moving: Promise<unknown> = Promise.resolve();
  async function move(id: string, ask: (task: string) => Promise<Told<null>>): Promise<Told<null>> {
    const press = () => ask(id);
    // One that failed holds up none after it; its own caller hears of it.
    const turn = moving.then(press, press);
    moving = turn;
    const told = await turn;
    if (told.is === 'refused') {
      const { [id]: _back, ...takenOffAtMs } = read().takenOffAtMs;
      set({ takenOffAtMs, refusal: { task: id, why: told.why } });
    }
    await refresh();
    return told;
  }
  /** A removed task that could not go stands on the list again, and its card says why. */
  async function forgotten(id: string): Promise<boolean> {
    const removed = read().removed[id];
    if (!removed) return (await move(id, link.takeOff)).is === 'done';
    const isGone = await folders.letGo(id, removed.branchTip);
    if (!isGone) set({ ...stands(id), notDeleted: new Set(read().notDeleted).add(id) });
    return isGone;
  }
  /** Takes the row off for as long as the way back is open, whichever screen is shown by then. */
  async function takeRowOff(id: string, removed?: RemovedTask) {
    const atMs = now();
    set({ takenOffAtMs: { ...read().takenOffAtMs, [id]: atMs }, ...(removed ? { removed: { ...read().removed, [id]: removed } } : null), ...leaves(id) });
    await sleep(PUT_BACK_WITHIN_MS);
    if (read().takenOffAtMs[id] === atMs) await forget(id);
  }
  /** The state in which a task that was off the list is on it again. */
  function stands(id: string): Pick<OffListState, 'takenOffAtMs' | 'removed'> {
    const { [id]: _at, ...takenOffAtMs } = read().takenOffAtMs;
    const { [id]: _how, ...removed } = read().removed;
    return { takenOffAtMs, removed };
  }
  /** Rust forgets the task; from here on nothing puts it back. It may refuse, and the task is listed again. */
  async function forget(id: string) {
    if (read().going.has(id)) return;
    set({ going: new Set(read().going).add(id) });
    const isGone = await forgotten(id).finally(() => set({ going: without(read().going, id) }));
    if (!isGone) return;
    onForgotten(id);
  }

  /** The row makes room for the way back; `forget` follows once that is gone. However Atlas ends before, the task is off the list. */
  async function takeOff(id: string) {
    void takeRowOff(id);
    await move(id, link.setAside);
  }

  async function putBack(id: string) {
    // Too late: a press now would show the task as saved while it goes.
    if (read().going.has(id)) return;
    const wasRemoved = read().removed[id] !== undefined;
    set({ ...stands(id), ...opens(id) });
    await (wasRemoved ? folders.bringBack(id) : move(id, link.putBack));
  }

  /**
   * Ends what runs, clears the folder away and takes the row off. Until `forget` all of it can be put back; a
   * task whose folder stays keeps its row. `isAsTold` is asked once nothing runs in it any more.
   */
  async function removeTask(id: string, removed: RemovedTask, isAsTold: () => Promise<boolean>): Promise<Removal> {
    if (read().removing.has(id)) return 'stays';
    set({ removing: new Set(read().removing).add(id), notDeleted: without(read().notDeleted, id), refusal: null });
    try {
      const task = taskOf(id);
      if (task && isOpen(task)) await endTask(id);
      const ended = taskOf(id);
      if (!ended || isOpen(ended)) return 'stays';
      if (!(await isAsTold())) return 'changed';
      const isCleared = ended.tidied !== null || (await folders.tidy(id));
      if (!isCleared) return 'stays';
      void takeRowOff(id, removed);
      return 'gone';
    } finally {
      set({ removing: without(read().removing, id) });
    }
  }

  return { takeOff, putBack, removeTask, forget };
}
