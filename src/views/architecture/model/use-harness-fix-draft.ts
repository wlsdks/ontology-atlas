import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';

import { selectArchitectureAgentRuntimes } from './architecture-agent';

/**
 * Hands a Setup problem to the map's agent conversation as a draft in its input box: nothing is
 * sent until the person presses send there. Null until a usable agent is found, so the action is
 * absent rather than a press that leads nowhere.
 */
export function useHarnessFixDraft(vaultRoot: string | null): ((prompt: string) => void) | null {
  const navigate = useNavigate({ from: '/$locale' });
  const [agentReady, setAgentReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void detectAcpRuntimes()
      .then((list) => {
        if (!cancelled) setAgentReady(selectArchitectureAgentRuntimes(list).length > 0);
      })
      .catch(() => {
        if (!cancelled) setAgentReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const draft = useCallback(
    (prompt: string) => {
      queueAgentChatIntent(null, prompt, vaultRoot, 'draft');
      void navigate(DESTINATION_ADDRESS.map);
    },
    [navigate, vaultRoot],
  );
  return agentReady ? draft : null;
}
