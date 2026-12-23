import { useCallback, useEffect, useState } from 'react';

import { signInHolder, type SignInHolder, type useAgentDoctor } from '@/features/acp-doctor';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

export interface ClaudeSignIn {
  press: () => void;
  running: boolean;
  failed: boolean;
}

/** Signs in to Claude from the error card, then tries again by itself while the card still asks for a sign-in. */
export function useClaudeSignIn({ needed, doctor, retry }: {
  needed: boolean;
  doctor: Pick<ReturnType<typeof useAgentDoctor>, 'signIn' | 'signingIn' | 'scanning' | 'reconnecting'>;
  retry: () => void;
}): ClaudeSignIn | null {
  const [failed, setFailed] = useState(false);
  if (failed && (!needed || doctor.scanning || doctor.reconnecting)) setFailed(false);
  const live = useLatestRef({ needed, retry });
  const { signIn } = doctor;
  const press = useCallback(() => {
    setFailed(false);
    void signIn().then((signedIn) => {
      if (!live.current.needed) return;
      if (signedIn) live.current.retry();
      else setFailed(true);
    });
  }, [live, signIn]);
  return needed ? { press, running: doctor.signingIn, failed } : null;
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
