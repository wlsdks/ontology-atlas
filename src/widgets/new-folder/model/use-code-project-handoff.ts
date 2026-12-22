import { useCallback, useRef } from 'react';
import { useLocale } from 'use-intl';

import { isGuardedRuntime } from '@/features/acp-session';
import { buildFromCodePrompt, type ProjectVaultLocation } from '@/features/first-run-starter';
import { queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * Hands the new project folder to a coding agent only when one is ready at the press. Without
 * one the folder still opens and nothing is queued, so no request waits to be sent later.
 */
export function useCodeProjectHandoff() {
  const locale = useLocale();
  const agentReady = useRef<Promise<boolean> | null>(null);

  const prepare = useCallback(() => {
    // Only a login check can answer ready: without one a signed-in agent reads as login-unknown.
    agentReady.current = detectAcpRuntimes({ probeLogin: true })
      .then((runtimes) =>
        (runtimes ?? []).some(
          (runtime) =>
            runtime.state === 'ready' &&
            runtime.verified &&
            isGuardedRuntime(runtime.id, runtime.isolated),
        ),
      )
      // Unread, no agent counts as ready, so the handoff waits for the person to start one.
      .catch((error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        return false;
      });
  }, []);

  const handoff = useCallback((location: ProjectVaultLocation) => {
    void (agentReady.current ?? Promise.resolve(false)).then((ready) => {
      if (!ready) return;
      const prompt = buildFromCodePrompt(location.projectRoot, null, location.vaultRoot, locale);
      /* The map may not be mounted yet, or may still show the previous folder; it holds the request until this one opens. */
      if (!requestAgentChat(null, prompt, location.vaultRoot)) queueAgentChatIntent(null, prompt, location.vaultRoot);
    });
  }, [locale]);

  return { prepare, handoff };
}
