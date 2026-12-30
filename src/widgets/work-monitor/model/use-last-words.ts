import { useEffect, useState } from 'react';

import type { Said } from '@/shared/contract/work-status';
import { deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { readLastWords } from '@/shared/lib/work-status/tauri-work-status';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';

import { FIRST_TRAIL_ASK_MS, TRAIL_ASK_MS } from '@/shared/lib/work-status/use-step-trail';

export interface WordsOfSession {
  request: Said | null;
  answer: Said | null;
}

/**
 * The person's latest request to the session of `pid` and its agent's answer, asked while the page is
 * visible. `pid` is `null` while the read is switched off or no such session is open: nothing is asked
 * then, and nothing held. Leaving the session tells Rust to let go; 10 s hidden does so here and there.
 */
export function useLastWords(root: string, pid: number | null): WordsOfSession | null {
  const [held, setHeld] = useState<(WordsOfSession & { pid: number }) | null>(null);

  useEffect(() => {
    if (pid === null) return;
    let next: CancelDelay | undefined;
    let forgetting: CancelDelay | undefined;
    let hiddenAtMs: number | null = null;
    /** Rises when an answer still on its way may no longer be taken. */
    let turn = 0;
    const stopAsking = () => {
      next?.();
      turn += 1;
    };
    const ask = async () => {
      const asked = turn;
      const reply = await readLastWords(root, pid);
      if (asked !== turn) return;
      const read = reply.kind === 'ok' && reply.value?.kind === 'read' ? reply.value : null;
      // Not read this time: another read ran, so what is held stays.
      if (read) setHeld({ pid, request: read.request, answer: read.answer });
      next = pollAgain(() => void ask(), read ? TRAIL_ASK_MS : FIRST_TRAIL_ASK_MS);
    };
    const onVisibility = () => {
      stopAsking();
      forgetting?.();
      if (document.visibilityState !== 'visible') {
        hiddenAtMs ??= Date.now();
        forgetting = deadline(() => setHeld(null), HIDDEN_KEEP_MS);
        return;
      }
      // A hidden page's timers may not have run.
      if (hiddenAtMs !== null && Date.now() - hiddenAtMs >= HIDDEN_KEEP_MS) setHeld(null);
      hiddenAtMs = null;
      void ask();
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopAsking();
      forgetting?.();
      document.removeEventListener('visibilitychange', onVisibility);
      setHeld(null);
      void readLastWords(root, null);
    };
  }, [root, pid]);

  return held !== null && held.pid === pid ? held : null;
}
