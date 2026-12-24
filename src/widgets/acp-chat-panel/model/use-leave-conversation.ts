import { useCallback, useState } from 'react';

import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** What a conversation has under way, which ends with its agent; `perhaps`: a command, where that cannot be told. */
export type WorkUnderWay = 'working' | 'waiting' | 'running' | 'perhaps';

interface LeaveQuestion {
  work: WorkUnderWay;
  leave: () => void;
}

interface LeaveConversationOptions {
  /** The turn under way, or null while the conversation rests. */
  work: 'working' | 'waiting' | null;
  leftRunning: () => Promise<boolean | null>;
  putAway: boolean;
}

/**
 * Asks once before the person moves the panel to another conversation while this one has work under
 * way: a folder has one agent, so it ends with the move. `go` hears whether they were asked.
 */
export function useLeaveConversation({ work, leftRunning, putAway }: LeaveConversationOptions) {
  const [question, setQuestion] = useState<LeaveQuestion | null>(null);
  if (putAway && question) setQuestion(null);
  const now = useLatestRef({ work, putAway });
  const leaveConversation = useCallback(async (go: (asked: boolean) => void) => {
    const running = now.current.work === null && await leftRunning();
    if (now.current.putAway) return;
    const underWay = now.current.work ?? (running === null ? 'perhaps' : running ? 'running' : null);
    if (underWay === null) go(false);
    else setQuestion({ work: underWay, leave: () => go(true) });
  }, [leftRunning, now]);
  return {
    leaveConversation,
    question: question?.work ?? null,
    stay: () => setQuestion(null),
    leave: () => {
      setQuestion(null);
      question?.leave();
    },
  };
}
