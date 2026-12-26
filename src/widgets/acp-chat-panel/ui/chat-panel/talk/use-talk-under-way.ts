import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { SessionTalk } from '@/features/acp-session';
import { talkBoxes } from '@/features/talk-box';

import { panelBoxOf } from '../../../model/use-panel-talk';

const NO_BOX = 'panel';

/** What is under way to the terminal of `talk`, and what came back from it, which goes to the panel's own box. */
export function useTalkUnderWay({ talk, sessionId, onWordsBack, onOpenTerminal }: {
  talk: SessionTalk | null;
  sessionId: string | null;
  onWordsBack: (words: string) => void;
  onOpenTerminal: () => void;
}) {
  // What became of the last message is still told once its terminal ended, in the same conversation.
  const [last, setLast] = useState<{ sessionId: string | null; terminal: string | null }>({ sessionId, terminal: null });
  const terminal = talk?.terminal ?? (last.sessionId === sessionId ? last.terminal : null);
  if (last.sessionId !== sessionId || last.terminal !== terminal) setLast({ sessionId, terminal });
  const key = terminal === null ? NO_BOX : panelBoxOf(terminal);
  const state = useSyncExternalStore(talkBoxes.subscribe, () => talkBoxes.read(key));
  const heard = talk?.heard ?? null;
  useEffect(() => {
    if (terminal === null || !heard) return;
    const leave = talkBoxes.follow(key, terminal, heard);
    return () => {
      leave();
      talkBoxes.forget(key);
    };
  }, [heard, key, terminal]);
  useEffect(() => {
    if (state.draft !== '') onWordsBack(talkBoxes.takeWords(key));
  }, [key, onWordsBack, state.draft]);
  const openTerminal = useCallback(() => {
    talkBoxes.looked(key);
    onOpenTerminal();
  }, [key, onOpenTerminal]);
  return useMemo(() => ({ state, openTerminal }), [openTerminal, state]);
}
