import type { TalkView } from '@/shared/contract/task-asks';

import type { TaskTalk, TaskTalkState } from './task-talk';

/** A conversation that goes on in a new terminal. */
export interface ResumedTalk extends TaskTalk {
  /** While what was said before still stands in for the new terminal, which told nothing of it yet. */
  standsIn: () => boolean;
}

/** Its own words have come, or it is known that none will. An end alone says neither. */
const isHeard = ({ talk, isUnread }: TaskTalkState): boolean =>
  isUnread || (talk !== null && (talk.hears === 'nothing' || talk.hears === 'unreadable' || talk.hears === 'no-more' || (talk.hears === 'yes' && (talk.lines.length > 0 || talk.earlier > 0 || talk.hasUnheardPast))));

/** What was said `before` goes on standing until the agent that opens it again tells the same and more, so the page never goes blank between. */
export function createResumedTalk(next: TaskTalk, before: TalkView): ResumedTalk {
  let isIn = true;
  let onTopMoves: (() => void) | null = null;
  const standIn = ({ talk }: TaskTalkState): TaskTalkState => ({
    // Until it has ended the box gives no words back: they are on their way.
    talk: { ...before, hears: 'yes', stands: talk?.stands === 'ended' ? 'ended' : 'no-turn', asks: [], sending: null, stopping: null, asksFirst: talk?.asksFirst ?? null },
    isUnread: false,
    isEarlierLost: false,
  });
  let shown = standIn(next.read());
  const hear = () => {
    const now = next.read();
    if (isIn && isHeard(now)) {
      if (now.talk && now.talk.lines[0]?.id !== before.lines[0]?.id) onTopMoves?.();
      isIn = false;
    }
    shown = isIn ? standIn(now) : now;
  };
  const listeners = new Set<() => void>();
  let close: (() => void) | null = null;
  return {
    standsIn: () => isIn,
    read: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      close ??= next.subscribe(() => {
        hear();
        listeners.forEach((each) => each());
      });
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        close?.();
        close = null;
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
