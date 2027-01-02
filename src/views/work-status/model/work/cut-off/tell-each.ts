import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { BoxNotice } from '@/features/talk-box';
import { runsAgent } from '@/widgets/work-monitor';

export type TellBecame = 'told' | 'refused' | 'unsure';

export interface TellEachParts {
  /** The message box of a task, which keeps what nobody sent also through a quit. */
  draftOf: (task: string) => string;
  write: (task: string, words: string) => void;
  noticeOf: (task: string) => BoxNotice | null;
  /** Sends what stands in the box of a task to its agent. `unsure`: it may stand in the terminal. */
  send: (task: string) => Promise<TellBecame>;
  now: () => number;
  wait: (ms: number) => Promise<void>;
}

/** One whose agent was at work as Atlas closed, is open again and was told nothing. */
export interface Untold {
  task: string;
  /** `ownWords`: the person had written there, and sends that themselves. */
  is: 'ready' | 'sending' | 'ownWords';
  notice: BoxNotice | null;
}

/** An agent that was only just opened hears nothing for a while. */
const NOT_YET = ['talk-send-no-talk', 'talk-send-not-heard', 'talk-send-line-not-found'];
const WAITS_MS = 20_000;
const AGAIN_MS = 1_000;

/** What agents cut off at work are told once they are open: each on a press of its own. */
export function createTellEach({ draftOf, write, noticeOf, send, now, wait }: TellEachParts) {
  /** Opened by the press for all of them. After a restart the box alone knows. */
  let opened: ReadonlySet<string> = new Set();
  let sending: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  const without = (set: ReadonlySet<string>, task: string) => new Set([...set].filter((one) => one !== task));
  const isNotYet = (notice: BoxNotice | null) => notice?.is === 'refused' && NOT_YET.includes(notice.code);

  async function sendOnceItHears(task: string): Promise<TellBecame> {
    const until = now() + WAITS_MS;
    for (;;) {
      const became = await send(task);
      if (became !== 'refused' || !isNotYet(noticeOf(task)) || now() >= until) return became;
      await wait(AGAIN_MS);
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    readSending: () => sending,
    /** The words wait in the box of the task, unless the person had begun to write there. */
    wasOpened(task: string, says: string) {
      if (draftOf(task).trim() === '') write(task, says);
      opened = new Set(opened).add(task);
      changed();
    },
    untoldAmong: (tasks: readonly StartedTask[], says: string): Untold[] =>
      tasks.flatMap(({ id, cutOff, terminals }): Untold[] => {
        if (cutOff !== null || !terminals.some(runsAgent)) return [];
        if (sending.has(id)) return [{ task: id, is: 'sending', notice: null }];
        const notice = noticeOf(id);
        const draft = draftOf(id).trim();
        if (draft === says) return [{ task: id, is: 'ready', notice }];
        return opened.has(id) && draft !== '' ? [{ task: id, is: 'ownWords', notice }] : [];
      }),
    async tell(task: string): Promise<TellBecame> {
      if (sending.has(task)) return 'refused';
      sending = new Set(sending).add(task);
      changed();
      try {
        return await sendOnceItHears(task);
      } finally {
        sending = without(sending, task);
        changed();
      }
    },
    /** They stay open and are told nothing. What the person wrote stays. */
    letBe(tasks: readonly string[], says: string) {
      for (const task of tasks) {
        if (draftOf(task).trim() === says) write(task, '');
        opened = without(opened, task);
      }
      changed();
    },
  };
}
