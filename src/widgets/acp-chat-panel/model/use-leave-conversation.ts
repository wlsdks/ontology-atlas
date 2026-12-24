import { useCallback, useEffect, useState } from 'react';

import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { useLookAgain } from './use-look-again';

/** What a conversation has under way, which ends with its agent; `perhaps`: a command, where that cannot be told. */
export type WorkUnderWay = 'working' | 'waiting' | 'running' | 'perhaps';

/** `finished`: what the question asked about ended while it was open, so leaving ends nothing. */
export type LeaveSubject = WorkUnderWay | 'finished';

interface LeaveQuestion {
  subject: LeaveSubject;
  leave: () => void;
}

interface LeaveConversationOptions {
  /** The turn under way, or null while the conversation rests. */
  work: 'working' | 'waiting' | null;
  leftRunning: () => Promise<boolean | null>;
  putAway: boolean;
}

const commandOf = (running: boolean | null) => (running === null ? 'perhaps' : running ? 'running' : null);

/**
 * Asks once before the person moves the panel to another conversation while this one has work under
 * way: a folder has one agent, so it ends with the move. `go` hears whether they were asked. An open
 * question follows that work, so it never says that a finished agent still works.
 */
export function useLeaveConversation({ work, leftRunning, putAway }: LeaveConversationOptions) {
  const [question, setQuestion] = useState<LeaveQuestion | null>(null);
  if (putAway && question) setQuestion(null);
  const now = useLatestRef({ work, putAway });
  const leaveConversation = useCallback(async (go: (asked: boolean) => void) => {
    const command = now.current.work === null ? commandOf(await leftRunning()) : null;
    if (now.current.putAway) return;
    const subject = now.current.work ?? command;
    if (subject === null) go(false);
    else setQuestion({ subject, leave: () => go(true) });
  }, [leftRunning, now]);

  const follow = useCallback((running: boolean | null) => {
    setQuestion((open) => open && { ...open, subject: commandOf(running) ?? 'finished' });
  }, []);
  const turnEnded = work === null && (question?.subject === 'working' || question?.subject === 'waiting');
  useEffect(() => {
    if (!turnEnded) return undefined;
    let over = false;
    void leftRunning().then((running) => {
      if (!over) follow(running);
    });
    return () => {
      over = true;
    };
  }, [follow, leftRunning, turnEnded]);
  useLookAgain(question && work === null ? () => void leftRunning().then(follow) : null);

  return {
    leaveConversation,
    question: question && (work ?? question.subject),
    stay: () => setQuestion(null),
    leave: () => {
      setQuestion(null);
      question?.leave();
    },
  };
}
