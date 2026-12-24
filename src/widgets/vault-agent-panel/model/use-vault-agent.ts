import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { buildSystemPrompt, type ScreenContextSnapshot } from '@/features/vault-agent';
import { folderHolds, folderWriter } from '@/shared/lib/agent-chat/folder-holds';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';

import { connectionKey, conversations, holdKey, type AgentConnection } from './conversation-store';
import { applyCard, runTurn } from './conversation-turn';
import type { VaultAgentNotices } from './turn-events';

export interface UseVaultAgentArgs {
  provider: ConnectionProvider | null;
  /** The typed runner address and the chosen model; a named vendor is never sent them. */
  localEndpoint: { baseUrl: string; model: string } | null;
  vaultPath: string | null;
  screenContext: ScreenContextSnapshot;
  projectInstructions: string | null;
  notices: VaultAgentNotices;
}

/** Seconds since `startedAt`, moving once a second: how long the person has waited, not fake progress. */
function useElapsedSeconds(startedAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return startedAt === null ? null : Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** Draws the folder's conversation from the store beside the page and sends it what the person does. */
export function useVaultAgent({ provider, localEndpoint, vaultPath: folder, screenContext, projectInstructions, notices }: UseVaultAgentArgs) {
  const vault = useLocalVault();
  const conversation = useSyncExternalStore(conversations.subscribe, () => conversations.read(folder), () => conversations.read(null));
  const folderBusy = useSyncExternalStore(folderHolds.subscribe, () => folderWriter(holdKey(folder), folder), () => null);

  const baseUrl = provider === 'local' ? localEndpoint?.baseUrl : undefined;
  const model = provider === 'local' ? localEndpoint?.model : undefined;
  const connection = useMemo<AgentConnection | null>(
    () => provider && { provider, localEndpoint: baseUrl !== undefined && model !== undefined ? { baseUrl, model } : null },
    [provider, baseUrl, model],
  );
  const consentKey = connectionKey(connection);
  useLayoutEffect(() => {
    if (folder) conversations.connect(folder, connection);
  }, [folder, connection]);
  useEffect(() => (folder ? conversations.view(folder) : undefined), [folder]);

  const system = useMemo(() => buildSystemPrompt(projectInstructions), [projectInstructions]);

  /** Connecting code changes no note, so the folder's refresh alone would not show it. */
  const readWrittenFolder = useCallback(() => {
    void vault.refresh();
    lookAtGitAgain();
  }, [vault]);

  const ask = async (text: string, construction: boolean) => {
    if (folder && connection) await runTurn({ folder, connection, text, construction, system, screenContext, notices, readWrittenFolder });
  };

  return {
    turns: conversation.turns,
    approval: conversation.approval,
    running: conversation.runStartedAt !== null,
    /** The turn of another conversation this folder waits for, before anything is sent here. */
    folderBusy,
    elapsedSeconds: useElapsedSeconds(conversation.runStartedAt),
    systemPrompt: system,
    sessionSummary: conversation.sessionSummary,
    conversationId: conversation.id,
    undoUnavailable: conversation.undoUnavailable,
    /** False from the render that names another connection, before the store has heard of it. */
    scopeAccepted: conversation.accepted && connectionKey(conversation.connection) === consentKey,
    send: (text: string) => ask(text, false),
    buildFromCode: (request: string) => ask(request, true),
    apply: async () => {
      if (folder && connection) await applyCard({ folder, connection, readWrittenFolder });
    },
    acceptScope: () => {
      if (folder && consentKey) conversations.accept(folder, consentKey);
    },
    stop: useCallback(() => { if (folder) conversations.stop(folder); }, [folder]),
    leaveOpen: useCallback((open: boolean) => { if (folder) conversations.leaveOpen(folder, open); }, [folder]),
    cancelApproval: () => { if (folder) conversations.cancelCard(folder); },
  };
}
