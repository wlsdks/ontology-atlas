import { useEffect, useState } from 'react';

import { EXIT_WINDOW_MS } from '@/shared/lib/render-timing/use-presence';
import { holdFor } from '@/shared/lib/scheduling/delays';

export type Answer = 'allow' | 'reject' | 'correct' | 'always';

/**
 * The answer given to one request, keyed by `reviewStateKey` so a new request starts unanswered.
 * `answerWith` runs the answer once: a second press after it settled does nothing, and a throwing
 * send is recorded as failed so the person can try again. `wasLost`: an answer to this request was
 * sent before and did not arrive.
 */
export function usePermissionAnswer(reviewStateKey: string, wasLost: boolean) {
  const [answer, setAnswer] = useState<{ key: string; choice: Answer; outcome: 'done' | 'failed' } | null>(null);
  const answered = answer?.key === reviewStateKey ? answer.choice : null;
  const outcome = answer?.key === reviewStateKey ? answer.outcome : null;
  const failed = outcome === 'failed' || (outcome === null && wasLost);
  const settled = outcome === 'done';
  const [receiptKey, setReceiptKey] = useState<string | null>(null);
  const receiptReady = settled && receiptKey === reviewStateKey;
  useEffect(() => {
    if (!settled) return;
    const id = holdFor(() => setReceiptKey(reviewStateKey), EXIT_WINDOW_MS * 2);
    return () => id();
  }, [settled, reviewStateKey]);

  const answerWith = (choice: Answer, action: () => void) => {
    if (settled) return;
    try {
      action();
    } catch {
      setAnswer({ key: reviewStateKey, choice, outcome: 'failed' });
      return;
    }
    setAnswer({ key: reviewStateKey, choice, outcome: 'done' });
  };
  const showReceipt = () => setReceiptKey(reviewStateKey);

  return { answered, outcome, failed, settled, receiptReady, showReceipt, answerWith };
}
