import { useCallback, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import { isGuardedRuntime } from '@/features/acp-session';
import { buildFromCodePrompt, type ProjectVaultLocation } from '@/features/first-run-starter';
import { queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { usableDefault, useAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';

/** The agent that reads the code as soon as the folder is made. */
export interface CodeReadingAgent {
  id: string;
  label: string;
}

/**
 * Hands the new project folder to a coding agent only when the question named that agent, so nothing
 * is read by one the person was not told of. Without a named one the folder still opens and nothing is
 * queued: the map's start screen says where the code goes and offers the press.
 */
export function useCodeProjectHandoff() {
  const locale = useLocale();
  const defaultRuntime = useAgentDefaults().conversation.runtime;
  const [agent, setAgent] = useState<CodeReadingAgent | null>(null);
  const check = useRef(0);

  const prepare = useCallback(() => {
    const own = (check.current += 1);
    // Only a login check can answer ready: without one a signed-in agent reads as login-unknown.
    detectAcpRuntimes({ probeLogin: true }).then(
      (runtimes) => {
        if (own !== check.current) return;
        const ready = (runtimes ?? []).filter(
          (runtime) => runtime.state === 'ready' && runtime.verified && isGuardedRuntime(runtime.id, runtime.isolated),
        );
        // A folder not made yet remembers no agent: the app's default for conversations, else the first ready.
        const id = usableDefault(defaultRuntime, ready);
        const chosen = ready.find((runtime) => runtime.id === id) ?? ready[0];
        setAgent(chosen ? { id: chosen.id, label: chosen.label } : null);
      },
      // Unread, no agent counts as ready, so the handoff waits for the person to start one.
      (error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        if (own === check.current) setAgent(null);
      },
    );
  }, [defaultRuntime]);

  const handoff = useCallback((location: ProjectVaultLocation) => {
    if (agent === null) return;
    const prompt = buildFromCodePrompt(location.projectRoot, null, location.vaultRoot, locale);
    /* The map may not be mounted yet, or may still show the previous folder; it holds the request until this one opens. */
    if (!requestAgentChat(agent.id, prompt, location.vaultRoot)) queueAgentChatIntent(agent.id, prompt, location.vaultRoot);
  }, [agent, locale]);

  return { agent, prepare, handoff };
}
