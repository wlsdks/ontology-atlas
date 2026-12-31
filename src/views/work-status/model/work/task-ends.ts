import type { SettledAs, TaskEnd, TaskEndsOutput } from '@/shared/contract/task-asks';
import type { Reply } from '@/shared/lib/atlas-client/call';

export type TaskEnds = ReadonlyMap<string, TaskEnd>;

export interface TaskEndsParts {
  ask: () => Promise<Reply<TaskEndsOutput, string>>;
  /** Whether it is kept; `false` also where a later end came meanwhile. */
  settle: (task: string, end: string, as: SettledAs) => Promise<boolean>;
}

/** What came of each task, by task. One for the page: asked when told to, one question at a time. */
export function createTaskEnds({ ask, settle }: TaskEndsParts) {
  let told: TaskEnds = new Map();
  let isTold = false;
  let isAsking = false;
  let isWanted = false;
  /** By end: an answer that was asked for before a press tells of it no more than the disk had then. */
  const settledHere = new Map<string, SettledAs>();
  const listeners = new Set<() => void>();

  const take = (ends: Iterable<TaskEnd>) => {
    told = new Map(Array.from(ends, (end) => [end.task, { ...end, came: { ...end.came, settled: settledHere.get(end.came.id) ?? end.came.settled } }]));
    listeners.forEach((listener) => listener());
  };

  async function want() {
    isWanted = true;
    if (isAsking) return;
    isAsking = true;
    try {
      while (isWanted) {
        isWanted = false;
        const reply = await ask();
        if (reply.kind !== 'ok') continue;
        isTold = true;
        take(reply.value.ends);
      }
    } finally {
      isAsking = false;
    }
  }

  return {
    read: () => told,
    isTold: () => isTold,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    want,
    /** Shown at once; what the disk did not take comes back with the next answer. */
    async settle(task: string, end: string, as: SettledAs) {
      settledHere.set(end, as);
      take(told.values());
      if (await settle(task, end, as)) return;
      settledHere.delete(end);
      await want();
    },
  };
}
