import { useEffect } from 'react';

import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import type { ChatAgentEntry } from './chat-agents';

/**
 * The panel offers whom the list of agents found, so the list is read again once the account on this page says another
 * thing: the person signed in or out in their terminal. `account` is null while it says neither.
 */
export function useListCatchesUp(entry: ChatAgentEntry | null, account: 'in' | 'out' | null): void {
  const id = entry?.id;
  const reason = entry?.lane.reason;
  const isListAsked = reason === undefined || reason === 'checking' || reason === 'detecting';
  const isBehind = (account === 'in' && reason !== 'ready' && !isListAsked) || (account === 'out' && reason === 'ready');
  useEffect(() => {
    if (isBehind) announceAgentRuntimesChanged(account === 'in' ? id : undefined);
  }, [account, id, isBehind]);
}
