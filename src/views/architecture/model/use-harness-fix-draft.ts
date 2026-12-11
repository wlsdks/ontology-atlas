import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { isGuardedRuntime } from '@/features/acp-session';
import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

/**
 * Only a present, verified runtime with an app-owned write checkpoint may take the draft.
 * `login-needed` is a measured sign-out and is refused; `login-unknown` means the probe itself
 * failed (as under load), so it is admitted rather than hiding a runtime that works.
 */
function canTakeDraft(runtimes: readonly AcpRuntimeStatus[] | null | undefined): boolean {
  return (runtimes ?? []).some(
    (runtime) =>
      (runtime.state === 'ready' || runtime.state === 'login-unknown') &&
      runtime.verified &&
      isGuardedRuntime(runtime.id, runtime.isolated),
  );
}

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
      queueAgentChatIntent(null, prompt, vaultRoot, 'draft');
      void navigate(DESTINATION_ADDRESS.map);
    },
    [navigate, vaultRoot],
  );
  return agentReady ? draft : null;
}
