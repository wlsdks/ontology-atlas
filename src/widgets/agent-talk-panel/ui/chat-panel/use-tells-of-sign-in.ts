import { useEffect, useRef } from 'react';

import { noteSignIn } from '@/shared/lib/agent-chat/refused-sign-ins';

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
