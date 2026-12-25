import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import { signInHolder, type SignInHolder, type useAgentDoctor } from '@/features/acp-doctor';
import { announceAcpRuntimesChanged, onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

export interface ClaudeSignIn {
  press: (way: SignInWay) => void;
  running: boolean;
  cancel: () => void;
  /** The cancel was pressed and the sign-in has not ended yet. */
  ending: boolean;
  failed: boolean;
  /** Ends a sign-in that waits, here or on another screen, and starts the chat on the sign-in there is. */
  tryAgain: () => void;
  startingAgain: boolean;
}

/** Signs in to Claude from the error card, then tries again by itself while the card still asks for a sign-in. */
export function useClaudeSignIn({ runtimeId, needed, doctor, pressRef, retry }: {
  runtimeId: string;
  needed: boolean;
  doctor: Pick<ReturnType<typeof useAgentDoctor>, 'signIn' | 'signingIn' | 'cancelSignIn' | 'endingSignIn' | 'scanning' | 'reconnecting'>;
  /** Where the connection check on the card finds this press, so its Sign in goes on by itself too. */
  pressRef: RefObject<((way: SignInWay) => void) | null>;
  retry: () => void;
}): ClaudeSignIn | null {
  const [failed, setFailed] = useState(false);
  if (failed && (!needed || doctor.scanning || doctor.reconnecting)) setFailed(false);
  const live = useLatestRef({ needed, retry });
  const latest = useRef(0);
  const [startingAgain, setStartingAgain] = useState(false);
  const { signIn, cancelSignIn } = doctor;
  const press = useCallback((way: SignInWay) => {
    latest.current += 1;
    const mine = latest.current;
    setFailed(false);
    void signIn(way).then((end) => {
      // Every screen that waits for this sign-in hears it, this one included.
      if (end === 'signedIn') announceAcpRuntimesChanged(runtimeId);
      else if (mine === latest.current && live.current.needed) setFailed(end === 'notFinished');
    });
  }, [live, runtimeId, signIn]);
  useEffect(() => (needed ? onAcpRuntimesChanged((signedIn) => {
    if (signedIn === runtimeId) live.current.retry();
  }) : undefined), [live, needed, runtimeId]);
  const tryAgain = useCallback(() => {
    latest.current += 1;
    setFailed(false);
    setStartingAgain(true);
    void cancelSignIn().then(() => {
      setStartingAgain(false);
      if (live.current.needed) live.current.retry();
    });
  }, [live, cancelSignIn]);
  useEffect(() => {
    pressRef.current = needed ? press : null;
  }, [needed, press, pressRef]);
  const cancel = useCallback(() => void cancelSignIn(), [cancelSignIn]);
  return needed ? { press, running: doctor.signingIn, cancel, ending: doctor.endingSignIn, failed, tryAgain, startingAgain } : null;
}

/**
 * Whose sign-in it is, asked once per card. The answer changes the card's words and its first button,
 * so it waits while the pointer or the focus is on the card.
 */
export function useSignInHolder(runtimeId: string, asked: boolean, handOnCard: boolean): SignInHolder | null {
  const [answer, setAnswer] = useState<SignInHolder | null>(null);
  const [settled, setSettled] = useState<SignInHolder | null>(null);
  useEffect(() => {
    if (!asked) return;
    let alive = true;
    void signInHolder(runtimeId).then((holder) => {
      if (alive) setAnswer(holder);
    }, (error: unknown) => {
      // The card already stands on "not known": both buttons, Try again first.
      reportWebviewError('unhandledrejection', error);
    });
    return () => {
      alive = false;
    };
  }, [asked, runtimeId]);
  if (answer !== settled && !handOnCard) setSettled(answer);
  return settled;
}
