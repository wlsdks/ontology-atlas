import type { TalkView } from '@/shared/contract/task-asks';

import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

import type { TaskTalk, TaskTalkState } from './task-talk';

/** Longer than Claude Code takes to load. */
export const LOADS_WITHIN_MS = 12_000;
/** The old words are told anew one by one, within a fifth of a second. A record that holds fewer than stood here is waited for no longer. */
export const TOLD_WITHIN_MS = 1000;

/** What was said, not all lines: a terminal tells of more beside it than the program's own record. */
const wordsIn = ({ lines }: Pick<TalkView, 'lines'>) => lines.filter(({ body }) => body.kind === 'person' || body.kind === 'words').length;

/** It is known that no words will come. An end alone does not say so. */
const isSilent = ({ talk, isUnread }: TaskTalkState): boolean => isUnread || talk?.hears === 'nothing' || talk?.hears === 'unreadable' || talk?.hears === 'no-more';
const hasBegun = ({ talk }: TaskTalkState): boolean => talk?.hears === 'yes' && (talk.lines.length > 0 || talk.earlier > 0 || talk.hasUnheardPast);

/** What was said `before` goes on standing until the agent that opens it again tells the same and more, so the page never goes blank between. */
export function createResumedTalk(next: TaskTalk, before: TalkView): TaskTalk {
  let isIn = true;
  let isSlow = false;
  let tells: CancelDelay | null = null;
  let loads: CancelDelay | null = null;
  let onTopMoves: (() => void) | null = null;
  const standIn = ({ talk }: TaskTalkState): TaskTalkState => ({
    // Until it has ended the box gives no words back: they are on their way.
    talk: { ...before, hears: 'yes', stands: talk?.stands === 'ended' ? 'ended' : 'no-turn', asks: [], sending: null, stopping: null, asksFirst: talk?.asksFirst ?? null },
    isUnread: false,
    isEarlierLost: false,
    isStandIn: true,
    isSlow,
  });
  let shown = standIn(next.read());
  const listeners = new Set<() => void>();
  const hear = (isWaitOver = false) => {
    const now = next.read();
    if (isIn && hasBegun(now)) tells ??= deadline(() => hear(true), TOLD_WITHIN_MS);
    if (isIn && (isWaitOver || isSilent(now) || (hasBegun(now) && wordsIn(now.talk!) >= wordsIn(before)))) {
      // The same words come under other names, so all of them are drawn anew.
      onTopMoves?.();
      isIn = false;
      tells?.();
      loads?.();
    }
    shown = isIn ? standIn(now) : now;
    listeners.forEach((each) => each());
  };
  let close: (() => void) | null = null;
  return {
    read: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      close ??= next.subscribe(() => hear());
      if (isIn && !isSlow) loads ??= deadline(() => {
        isSlow = true;
        hear();
      }, LOADS_WITHIN_MS);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        close?.();
        tells?.();
        loads?.();
        [close, tells, loads] = [null, null, null];
      };
    },
    hearTopMoves(listener) {
      onTopMoves = listener;
      const leave = next.hearTopMoves(() => {
        if (!isIn) listener();
      });
      return () => {
        onTopMoves = null;
        leave();
      };
    },
    loadEarlier: async () => {
      if (!isIn) await next.loadEarlier();
    },
  };
}
