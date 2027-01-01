import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { hasTalk } from '@/features/agent-talk';
import { detectAgentRuntimes, type AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';

/**
 * Only a present, verified runtime with an app-owned write checkpoint may take the draft.
 * `login-needed` is a measured sign-out and is refused; `login-unknown` means the probe itself
 * failed (as under load), so it is admitted rather than hiding a runtime that works.
 */
function canTakeDraft(runtimes: readonly AgentRuntimeStatus[] | null | undefined): boolean {
  return (runtimes ?? []).some(
    (runtime) =>
      (runtime.state === 'ready' || runtime.state === 'login-unknown') &&
      runtime.verified &&
      hasTalk(runtime.id),
  );
}

/**
 * Puts a request in the input box of the talk beside Harness, or of the map's talk where none beside
 * this page takes it. Nothing is sent until the person presses send. Null until a usable agent is
 * found, so the action is absent rather than a press that leads nowhere.
 */
export function useHarnessFixDraft(vaultRoot: string | null): ((prompt: string) => void) | null {
  const navigate = useNavigate({ from: '/$locale' });
  const [agentReady, setAgentReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void detectAgentRuntimes()
      .then((list) => {
        if (!cancelled) setAgentReady(canTakeDraft(list));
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
      if (requestAgentChat(null, prompt, vaultRoot, 'draft')) return;
      queueAgentChatIntent(null, prompt, vaultRoot, 'draft');
      void navigate(DESTINATION_ADDRESS.map);
    },
    [navigate, vaultRoot],
  );
  return agentReady ? draft : null;
}
