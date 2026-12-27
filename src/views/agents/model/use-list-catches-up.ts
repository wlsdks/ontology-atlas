import { useEffect } from 'react';

import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import type { ChatAgentEntry } from './chat-agents';

/**
 * The panel offers whom the list of agents found, so the list is read again once the account on this page says another
 * thing: the person signed in or out in their terminal. `account` is null while it says neither.
 */
export function useListCatchesUp({ runtime, lane }: ChatAgentEntry, account: 'in' | 'out' | null): void {
  const isListAsked = lane.reason === 'checking' || lane.reason === 'detecting';
  const isBehind = (account === 'in' && lane.reason !== 'ready' && !isListAsked) || (account === 'out' && lane.reason === 'ready');
  useEffect(() => {
    if (isBehind) announceAgentRuntimesChanged(account === 'in' ? runtime.id : undefined);
  }, [account, isBehind, runtime.id]);
}
