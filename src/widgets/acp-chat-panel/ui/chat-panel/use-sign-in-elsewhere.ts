import { useEffect, useRef, useState } from 'react';

import { signInHolder, type SignInHolder } from '@/features/acp-doctor';
import { noteSignIn } from '@/shared/lib/agent-chat/refused-sign-ins';
import { onAcpRuntimesChanged, onAgentReady } from '@/shared/lib/agent-chat/runtimes-changed';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** Opens the chat again once Agents has signed this agent in or found it signed in; what was typed waits for its Send. */
export function useSignedInOnAgents({ runtimeId, needed, retry }: { runtimeId: string; needed: boolean; retry: () => void }) {
  const live = useLatestRef(retry);
  useEffect(() => {
    if (!needed) return undefined;
    const open = (signedIn: string | null) => {
      if (signedIn === runtimeId) live.current();
    };
    const stops = [onAcpRuntimesChanged(open), onAgentReady(open)];
    return () => stops.forEach((stop) => stop());
  }, [live, needed, runtimeId]);
}

/** Tells Agents what a turn showed of the sign-in: refused, or good where the agent answered. Opening a chat shows neither. */
export function useTellsOfSignIn({ runtimeId, isRefused, busy, isAnswered }: { runtimeId: string; isRefused: boolean; busy: boolean; isAnswered: boolean }) {
  const wasBusy = useRef(false);
  useEffect(() => {
    const hasEnded = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (isRefused) noteSignIn(runtimeId, 'refused');
    else if (hasEnded && isAnswered) noteSignIn(runtimeId, 'holds');
  }, [busy, isAnswered, isRefused, runtimeId]);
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
