import { useEffect, useRef } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useOpenWhereWaiting, waitsBehindDoor } from '@/shared/lib/agent-chat/open-where-waiting';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { conversations } from './conversation-store';

/**
 * Opens the map's dock on arrival when a conversation was left there: the coding agent's when its
 * card waits, the built-in agent's when its turn runs, its card waits or its panel was left open.
 * One at work is never closed by the other. `codingAgentFolder` and `builtInFolder` are the open
 * folder once that agent can answer there; each is checked once.
 */
export function useReturningConversation({ codingAgentFolder, builtInFolder, open }: {
  codingAgentFolder: string | null;
  builtInFolder: string | null;
  open: (agent: 'coding' | 'built-in') => void;
}): void {
  const openRef = useLatestRef(open);
  useOpenWhereWaiting(codingAgentFolder, DESTINATION_ADDRESS.map, () => {
    if (!builtInFolder || !conversations.isAtWork(builtInFolder)) open('coding');
  });
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (!builtInFolder || checked.current === builtInFolder) return;
    checked.current = builtInFolder;
    if (!conversations.comesBack(builtInFolder)) return;
    if (conversations.isAtWork(builtInFolder) || !waitsBehindDoor(builtInFolder, DESTINATION_ADDRESS.map)) openRef.current('built-in');
  }, [builtInFolder, openRef]);
}
