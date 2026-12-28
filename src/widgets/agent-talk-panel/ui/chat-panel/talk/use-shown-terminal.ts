import { useCallback, useState } from 'react';

import type { SessionTalk } from '@/features/agent-talk';

/**
 * The terminal the panel shows in place of its conversation: by itself while only that can go on and after a command,
 * and on a press. It goes back once the program goes on, or as the person says, until something new needs it.
 */
export function useShownTerminal(talk: SessionTalk | null) {
  const terminal = talk?.terminal ?? null;
  const needs = talk?.needs ?? null;
  const command = talk?.command ?? null;
  const [at, setAt] = useState({ terminal, needs, command, isShown: needs !== null || command !== null, isTurnedTo: false });
  if (at.terminal !== terminal || at.needs !== needs || at.command !== command) setAt({ terminal, needs, command, isShown: needs !== null || command !== null, isTurnedTo: false });
  const showTerminal = useCallback(() => setAt((now) => ({ ...now, isShown: true, isTurnedTo: true })), []);
  const hideTerminal = useCallback(() => setAt((now) => ({ ...now, isShown: false })), []);
  return { shownTerminal: at.isShown ? terminal : null, isTurnedTo: at.isTurnedTo, showTerminal, hideTerminal };
}
