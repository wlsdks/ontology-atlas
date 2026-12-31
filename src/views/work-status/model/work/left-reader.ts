import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

import type { LeftOfTask } from './left-to-do';

export interface LeftQuestion {
  repository: string;
  tasks: readonly { id: string; folder: string; /** Its own agent runs there, so one more is another's. */ hasAgent: boolean }[];
  /** Asked anew once one of these is another. */
  signs: readonly unknown[];
}

/** Another read ran, or Git was late for a part: how long until it is asked once more. */
const AGAIN_MS = 3_000;
const MOST_TRIES = 5;

interface Asked {
  signs: readonly unknown[];
  /** Zero once every task was read whole. */
  triesLeft: number;
}

const areSame = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((sign, index) => Object.is(sign, b[index]));

/** What the tasks of other projects left, one question at a time. `read` answers for the tasks it could read whole. */
export function createLeftReader(read: (question: LeftQuestion) => Promise<ReadonlyMap<string, LeftOfTask>>) {
  let state: ReadonlyMap<string, LeftOfTask> = new Map();
  let wanted: readonly LeftQuestion[] = [];
  let isAsking = false;
  let cancel: CancelDelay | null = null;
  const asked = new Map<string, Asked>();
  const listeners = new Set<() => void>();

  const isNew = ({ repository, signs }: LeftQuestion) => {
    const before = asked.get(repository);
    return before === undefined || !areSame(before.signs, signs);
  };
  const isUnfinished = ({ repository }: LeftQuestion) => (asked.get(repository)?.triesLeft ?? 0) > 0;

  async function ask(question: LeftQuestion) {
    const { repository, signs, tasks } = question;
    const triesLeft = (isNew(question) ? MOST_TRIES : asked.get(repository)!.triesLeft) - 1;
    const mine: Asked = { signs, triesLeft };
    asked.set(repository, mine);
    const found = await read(question);
    if (tasks.every(({ id }) => found.has(id))) mine.triesLeft = 0;
    state = new Map([...state, ...found]);
    for (const listener of listeners) listener();
  }

  async function run() {
    if (isAsking) return;
    isAsking = true;
    for (let next = wanted.find(isNew); next; next = wanted.find(isNew)) await ask(next);
    isAsking = false;
    if (cancel === null && wanted.some(isUnfinished)) cancel = pollAgain(() => void tryAgain(), AGAIN_MS);
  }

  async function tryAgain() {
    cancel = null;
    if (isAsking) return;
    isAsking = true;
    for (const question of wanted.filter(isUnfinished)) await ask(question);
    isAsking = false;
    void run();
  }

  return {
    read: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The first is asked first. */
    want(questions: readonly LeftQuestion[]) {
      wanted = questions;
      void run();
    },
    /** Nothing is asked until it is wanted again, and then all of it anew. */
    stop() {
      wanted = [];
      asked.clear();
      cancel?.();
      cancel = null;
    },
  };
}
