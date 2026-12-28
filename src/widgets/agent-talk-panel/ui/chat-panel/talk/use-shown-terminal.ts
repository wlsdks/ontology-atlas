import { useCallback, useState } from 'react';

import type { SessionTalk } from '@/features/agent-talk';

/**
 * The terminal the panel shows in place of its conversation: by itself while only that can go on and after a command,
 * and on a press, which starts the program where none runs. It goes back once the program goes on, or as the person
 * says, until something new needs it. One that a press started stays until the person turns back.
 */
export function useShownTerminal(talk: SessionTalk) {
  const { terminal, needs, command, openTerminal } = talk;
  const [at, setAt] = useState({ terminal, needs, command, isShown: needs !== null || command !== null, isTurnedTo: false, isComing: false, isStartedHere: false });
  if (at.terminal !== terminal || at.needs !== needs || at.command !== command) {
    const hasCome = at.isComing && terminal !== null;
    const isStartedHere = hasCome || (at.isStartedHere && at.terminal === terminal);
    setAt({ terminal, needs, command, isShown: isStartedHere || needs !== null || command !== null, isTurnedTo: isStartedHere, isComing: at.isComing && !hasCome, isStartedHere });
  }
  const showTerminal = useCallback(() => {
    if (terminal !== null) return setAt((now) => ({ ...now, isShown: true, isTurnedTo: true }));
    setAt((now) => ({ ...now, isComing: true }));
    void openTerminal().then((hasCome) => {
      if (!hasCome) setAt((now) => ({ ...now, isComing: false }));
    });
  }, [openTerminal, terminal]);
  const hideTerminal = useCallback(() => setAt((now) => ({ ...now, isShown: false, isStartedHere: false })), []);
  return { shownTerminal: at.isShown ? terminal : null, isTurnedTo: at.isTurnedTo, isTerminalComing: at.isComing, showTerminal, hideTerminal };
}
