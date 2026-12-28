import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import type { TalkView } from '@/shared/contract/task-asks';

import { talkBoxes } from '../model/page-talk-boxes';
import type { TalkBoxState } from '../model/talk-boxes';

export interface TalkBoxParts {
  /** What the words belong to, as a task: they stay with it through another terminal. */
  boxKey: string;
  terminal: string;
  talk: { subscribe: (listener: () => void) => () => void; read: () => { talk: TalkView | null } };
  onOpenTerminal: () => void;
  /** The message shows in the terminal: a command, or a line for the shell that waits there for Enter. */
  onSentToTerminal: () => void;
  /** While no agent runs: opens one with the words, and tells its terminal. */
  onStart?: (text: string) => Promise<string | null>;
}

export interface TalkBoxHandle {
  state: TalkBoxState;
  write: (text: string) => void;
  send: () => void;
  stop: () => void;
  openTerminal: () => void;
}

/** The box of one conversation, which it follows for as long as this is mounted. */
export function useTalkBox({ boxKey, terminal, talk, onOpenTerminal, onSentToTerminal, onStart }: TalkBoxParts): TalkBoxHandle {
  const state = useSyncExternalStore(talkBoxes.subscribe, () => talkBoxes.read(boxKey));
  useEffect(() => talkBoxes.follow(boxKey, terminal, talk), [boxKey, terminal, talk]);
  const openTerminal = useCallback(() => {
    talkBoxes.looked(boxKey);
    onOpenTerminal();
  }, [boxKey, onOpenTerminal]);
  return useMemo(() => ({
    state,
    write: (text) => talkBoxes.write(boxKey, text),
    send: () => void (onStart ? talkBoxes.start(boxKey, onStart) : talkBoxes.send(boxKey, terminal).then((became) => { if (became === 'typed-only' || became === 'command-entered') onSentToTerminal(); })),
    stop: () => void talkBoxes.stop(boxKey, terminal),
    openTerminal,
  }), [state, boxKey, terminal, openTerminal, onSentToTerminal, onStart]);
}
