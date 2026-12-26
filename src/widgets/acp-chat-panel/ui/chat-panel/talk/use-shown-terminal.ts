import { useCallback, useState } from 'react';

import type { SessionTalk } from '@/features/acp-session';

/**
 * The terminal the panel shows in place of its conversation: by itself while only that can go on, and on a
 * press. It goes back once Claude Code goes on, or as the person says, until something new needs it.
 */
export function useShownTerminal(talk: SessionTalk | null) {
  const terminal = talk?.terminal ?? null;
  const needs = talk?.needs ?? null;
  const [at, setAt] = useState<{ terminal: string | null; needs: SessionTalk['needs']; isShown: boolean; isTurnedTo: boolean }>({ terminal, needs, isShown: needs !== null, isTurnedTo: false });
  if (at.terminal !== terminal || at.needs !== needs) setAt({ terminal, needs, isShown: needs !== null, isTurnedTo: false });
  const showTerminal = useCallback(() => setAt((now) => ({ ...now, isShown: true, isTurnedTo: true })), []);
  const hideTerminal = useCallback(() => setAt((now) => ({ ...now, isShown: false })), []);
  return { shownTerminal: at.isShown ? terminal : null, isTurnedTo: at.isTurnedTo, showTerminal, hideTerminal };
}
