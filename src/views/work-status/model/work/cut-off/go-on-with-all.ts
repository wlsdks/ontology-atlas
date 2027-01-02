import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { StartedTask, Told } from '@/shared/lib/started-work/started-work-link';

import type { Refusal } from '../start-boxes';
import type { CutOffTasks, NotOpened, WhyNot } from './offer';
import type { Untold } from './tell-each';

export interface GoOnWithAllParts {
  /** The newest list, as each task's turn comes. */
  tasks: () => readonly StartedTask[];
  /** Opens one task with what its agent is told; `null` where its own Continue was pressed meanwhile. */
  open: (task: string, says: string) => Promise<Told<string> | null>;
  /** Resolves with the failure, and with `null` once none of them is offered any more. */
  letBe: (tasks: readonly string[]) => Promise<unknown>;
  /** One that was at work is open again and was told nothing. */
  onUntold: (task: string, says: string) => void;
}

export interface GoingOnWithAll {
  /** The one that opens now, and how many of the press are behind it. */
  opens: { now: string; done: number; total: number } | null;
  isStopping: boolean;
  failed: ReadonlyMap<string, WhyNot>;
  /** The last press came to its end: how many it opened, and whether that was every task there was. */
  ended: { opened: number; isAll: boolean } | null;
  /** Why the tasks could not be let be. */
  notLetBe: unknown;
}

const AT_REST: GoingOnWithAll = { opens: null, isStopping: false, failed: new Map(), ended: null, notLetBe: null };

const whyOfAccount = (why: AccountRefusal): WhyNot => (why.is === 'folderGone' ? { is: 'accountGone' } : why.is === 'noConversation' ? { is: 'noConversation' } : { is: 'signIn' });

const whyOf = (why: Refusal): WhyNot => {
  if (why.is === 'tooManyTerminals') return { is: 'limit', most: why.most };
  return why.is === 'account' ? whyOfAccount(why.why) : { is: 'refused', why };
};

/** Goes on with the tasks Atlas cut off, one after another. It lives beside the page, so leaving the screen stops nothing. */
export function createGoOnWithAll({ tasks, open, letBe, onUntold }: GoOnWithAllParts) {
  let state = AT_REST;
  const listeners = new Set<() => void>();
  function set(next: Partial<GoingOnWithAll>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }
  let elsewhere: ReadonlySet<string> = new Set();
  const isStillCutOff = (id: string) => !elsewhere.has(id) && tasks().some((task) => task.id === id && task.cutOff !== null);
  const openOne = async (id: string, says: string): Promise<Told<string> | { is: 'refused'; why: Refusal } | null> => {
    try {
      return await open(id, says);
    } catch {
      return { is: 'refused', why: { is: 'callFailed' } };
    }
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => state,
    /** Whose conversation runs in another app by now. It would be open twice. */
    seesElsewhere: (tasks: ReadonlySet<string>) => void (elsewhere = tasks),
    /** Those at work first. `isAll`: no other task stands cut off. `tellsIt`: the press was for one alone, and showed that it is told `says`. */
    async start({ atWork, atRest }: Pick<CutOffTasks, 'atWork' | 'atRest'>, says: string, { isAll, tellsIt }: { isAll: boolean; tellsIt: boolean }) {
      if (state.opens !== null) return;
      const queue = [...atWork, ...atRest];
      const failed = new Map(state.failed);
      for (const id of queue) failed.delete(id);
      set({ failed, ended: null, notLetBe: null, isStopping: false });
      let opened = 0;
      for (const [done, id] of queue.entries()) {
        if (state.isStopping) return set({ opens: null, isStopping: false });
        // Its own Continue, another app, or a press that took it off the list came first.
        if (!isStillCutOff(id)) continue;
        set({ opens: { now: id, done, total: queue.length } });
        const wasAtWork = atWork.includes(id);
        const told = await openOne(id, wasAtWork && tellsIt ? says : '');
        if (told?.is !== 'refused') {
          opened += 1;
          if (told && wasAtWork && !tellsIt) onUntold(id, says);
          continue;
        }
        // The person ended it as it opened.
        if (told.why.is === 'ended') continue;
        // The list says so by itself, and stops once that one has ended: a reason kept here would outlive it.
        if (told.why.is === 'runsElsewhere') continue;
        const why = whyOf(told.why);
        // Full for one is full for those behind it.
        const these = why.is === 'limit' ? queue.slice(done).filter(isStillCutOff) : [id];
        set({ failed: new Map([...state.failed, ...these.map((each) => [each, why] as const)]) });
        if (why.is === 'limit') break;
      }
      set({ opens: null, isStopping: false, ended: { opened, isAll: isAll && state.failed.size === 0 } });
    },
    /** The one that opens now still opens. */
    stop: () => set({ isStopping: true }),
    /** They stay on the list as they are, and each can still go on alone. */
    async letBe(tasks: readonly string[]) {
      const notLetBe = await letBe(tasks);
      set(notLetBe === null ? { failed: new Map(), ended: null, notLetBe } : { notLetBe });
    },
    /** What the last press did was read. */
    forgetEnd: () => set({ ended: null }),
  };
}

/** What the card says now; `null` where there is nothing to say. */
export type CutOffCard =
  | ({ is: 'offers' } & CutOffTasks)
  | { is: 'opens'; now: string; done: number; total: number; isStopping: boolean; left: readonly NotOpened[] }
  /** Open again, and told nothing yet: each has a press of its own. */
  | { is: 'tells'; untold: readonly Untold[]; left: readonly NotOpened[] }
  /** `isAll` is false where some stay, which `left` then names. */
  | { is: 'opened'; count: number; left: readonly NotOpened[] };

export function cardOf(tasks: CutOffTasks, { opens, isStopping, ended }: Pick<GoingOnWithAll, 'opens' | 'isStopping' | 'ended'>, untold: readonly Untold[]): CutOffCard | null {
  const { atWork, atRest, left } = tasks;
  if (opens) return { is: 'opens', ...opens, isStopping, left };
  if (atWork.length + atRest.length > 0) return { is: 'offers', ...tasks };
  if (untold.length > 0) return { is: 'tells', untold, left };
  if (ended === null) return null;
  if (left.length > 0) return { is: 'opened', count: ended.opened, left };
  // One alone shows that it opened by itself.
  return ended.isAll && ended.opened > 1 ? { is: 'opened', count: ended.opened, left } : null;
}
