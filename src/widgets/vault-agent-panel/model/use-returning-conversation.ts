import { useEffect, useRef } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { conversationOpened, isConversationAskedFor, useOpenWhereWaiting, waitsBehindDoor, type OpensBecause } from '@/shared/lib/agent-chat/open-where-waiting';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { conversations } from './conversation-store';

/**
 * Opens the map's dock on arrival when a conversation was left there: the coding agent's when its
 * card waits or its dock was left open, the built-in agent's when its turn runs, its card waits or its
 * panel was left open. One at work is never closed by the other. `codingAgentFolder` and
 * `builtInFolder` are the open folder once that agent can answer there; each is checked once.
 * With `staysPutAway` one the person hid stays hidden, at work or waiting: Moru shows it.
 */
export function useReturningConversation({ codingAgentFolder, builtInFolder, isCodingDockOpen, staysPutAway, open }: {
  codingAgentFolder: string | null;
  builtInFolder: string | null;
  /** Whether the coding agent's dock is open; undefined while the app keeps it closed for something else. */
  isCodingDockOpen: boolean | undefined;
  staysPutAway: boolean;
  open: (agent: 'coding' | 'built-in', because?: OpensBecause) => void;
}): void {
  const openRef = useLatestRef(open);
  useOpenWhereWaiting(codingAgentFolder, DESTINATION_ADDRESS.map, (because) => {
    if (!builtInFolder || !conversations.isAtWork(builtInFolder)) open('coding', because);
  }, isCodingDockOpen, staysPutAway);
  const staysRef = useLatestRef(staysPutAway);
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (!builtInFolder || checked.current === builtInFolder) return;
    checked.current = builtInFolder;
    if (!conversations.comesBack(builtInFolder)) return;
    if (staysRef.current && !conversations.read(builtInFolder).leftOpen && !isConversationAskedFor(DESTINATION_ADDRESS.map)) return;
    if (conversations.isAtWork(builtInFolder) || !waitsBehindDoor(builtInFolder, DESTINATION_ADDRESS.map)) {
      openRef.current('built-in');
      conversationOpened(DESTINATION_ADDRESS.map);
    }
  }, [builtInFolder, openRef, staysRef]);
}
