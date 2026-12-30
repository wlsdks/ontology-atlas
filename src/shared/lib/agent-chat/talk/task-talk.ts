import type { EarlierLines, TalkChange, TalkView } from '@/shared/contract/task-asks';

import { isOfEarlier, taken, withEarlier } from './talk-view';

export interface TaskTalkParts {
  /** Reads the conversation until what it returns is called. */
  read: (reader: { onSnapshot: (talk: TalkView) => void; onChange: (change: TalkChange) => void; onFailed: () => void }) => () => void;
  /** The lines before `line`; `lost` where they are held no more. */
  before: (line: string) => Promise<EarlierLines | 'lost'>;
}

export interface TaskTalkState {
  /** `null` until the first answer. */
  talk: TalkView | null;
  /** Nothing can be read of this task. */
  isUnread: boolean;
  /** The lines before the first could not be had. */
  isEarlierLost: boolean;
  /** What was said before stands in for an agent that opens it again and told nothing of it yet. */
  isStandIn?: boolean;
  /** That agent takes longer than it needs to load, so it may ask something only its terminal shows. */
  isSlow?: boolean;
}

/** One task's conversation as the page holds it, for as long as somebody reads it. */
export function createTaskTalk({ read, before }: TaskTalkParts) {
  let state: TaskTalkState = { talk: null, isUnread: false, isEarlierLost: false };
  const listeners = new Set<() => void>();
  let close: (() => void) | null = null;
  let isAsking = false;
  let isAnswerOld = false;
  /** Hears just before the first line becomes another one, while the page still shows what stood. */
  let onTopMoves: (() => void) | null = null;

  const set = (change: Partial<TaskTalkState>) => {
    if (state.talk && change.talk && change.talk.lines[0]?.id !== state.talk.lines[0]?.id) onTopMoves?.();
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };
  const open = () => read({
    onSnapshot: (talk) => {
      isAnswerOld = true;
      set({ talk, isUnread: false, isEarlierLost: false });
    },
    onChange: (change) => {
      if (!state.talk) return;
      isAnswerOld ||= isOfEarlier(state.talk, change);
      set({ talk: taken(state.talk, change) });
    },
    onFailed: () => set({ talk: null, isUnread: true }),
  });

  return {
    read: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      close ??= open();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        close?.();
        close = null;
      };
    },
    /** One listener: the page that shows the lines. */
    hearTopMoves(listener: () => void) {
      onTopMoves = listener;
      return () => {
        onTopMoves = null;
      };
    },
    /** Asks for the lines before the first, once at a time, and again where they changed meanwhile. */
    async loadEarlier() {
      if (isAsking) return;
      isAsking = true;
      while (state.talk && state.talk.earlier > 0 && !state.isEarlierLost && listeners.size > 0) {
        isAnswerOld = false;
        const first = state.talk.lines[0];
        const answer = first ? await before(first.id) : 'lost';
        if (isAnswerOld || !state.talk) continue;
        set(answer !== 'lost' && answer.lines.length > 0 ? { talk: withEarlier(state.talk, answer) } : { isEarlierLost: true });
        break;
      }
      isAsking = false;
    },
  };
}

export type TaskTalk = ReturnType<typeof createTaskTalk>;
