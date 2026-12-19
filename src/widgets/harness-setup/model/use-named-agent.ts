import { useCallback, useEffect, useRef, useState } from 'react';

import { isGuardedRuntime, rememberedTool } from '@/features/acp-session';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { preferredConversationRuntime, useAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';

export interface NamedAgent {
  id: string;
  label: string;
}

/**
 * The agents a request can be sent to: verified, and stopped by the app before it writes. The scan
 * without a sign-in check knows no tool as `ready`, so there an unknown sign-in is let through; after
 * the check only `ready` is, as in the map's conversation.
 */
function sendable(runtimes: readonly AcpRuntimeStatus[] | null, checked: boolean): NamedAgent[] {
  return (runtimes ?? [])
    .filter(
      ({ id, state, verified, isolated }) =>
        (state === 'ready' || (!checked && state === 'login-unknown')) && verified && isGuardedRuntime(id, isolated),
    )
    .map(({ id, label }) => ({ id, label }));
}

const signedIn = () => detectAcpRuntimes({ probeLogin: true }).then((list) => sendable(list, true), () => []);

/**
 * The one agent a button names and its press sends to: the folder's kept tool, then the default,
 * then the first that is ready, as the map's conversation picks. `undefined` while nothing is known.
 */
export function useNamedAgent(vaultRoot: string): {
  agent: NamedAgent | null | undefined;
  /**
   * Hands the prompt to the named agent as the person's own turn, and answers whether it did: an
   * agent that has gone since it was named takes nothing, no other takes its place, and the button
   * names who is there now.
   */
  send: (prompt: string) => Promise<boolean>;
} {
  const defaultRuntime = useAgentDefaults().conversation.runtime;
  const [agents, setAgents] = useState<readonly NamedAgent[] | undefined>(undefined);
  const sending = useRef(false);
  useEffect(() => {
    let cancelled = false;
    const apply = (list: NamedAgent[]) => {
      if (!cancelled) setAgents(list);
    };
    void detectAcpRuntimes()
      .then((list) => {
        // An empty quick scan says nothing yet: the sign-in check may still find one.
        const found = sendable(list, false);
        if (found.length > 0) apply(found);
      }, () => undefined)
      .then(signedIn)
      .then(apply);
    return () => {
      cancelled = true;
    };
  }, []);

  const chosen = agents && preferredConversationRuntime(rememberedTool(vaultRoot), defaultRuntime, agents);
  const agent = agents && (agents.find(({ id }) => id === chosen) ?? agents[0] ?? null);
  const named = agent?.id;
  const send = useCallback(
    async (prompt: string) => {
      if (!named || sending.current) return false;
      sending.current = true;
      const now = await signedIn();
      sending.current = false;
      setAgents(now);
      if (!now.some(({ id }) => id === named)) return false;
      queueAgentChatIntent(named, prompt, vaultRoot, 'send');
      return true;
    },
    [named, vaultRoot],
  );
  return { agent, send };
}
