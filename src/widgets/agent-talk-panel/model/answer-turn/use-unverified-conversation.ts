import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import type { AgentTalkPanelProps } from '../../ui/chat-panel/chat-panel-props';
import { keptPanels } from '../kept-panels';
import { useVaultAgentRuntime, type VaultAgentRuntime } from '../use-vault-agent-runtime';
import { answerTurns } from './answer-turn-store';
import type { ConversationReports } from './answer-turns';
import { conversationRequests } from './conversation-request';

/** Every turn here may write; the conversation's undo covers what it changed. */
const writingTurn = () => false;
/** So another dock of the folder waits for the turn instead of ending it. */
const outlivesScreen = () => true;

/** The folder's one Unverified conversation with a tool; its turns' runs are owned by the same name. */
export function unverifiedKeepKey(rootPath: string, runtimeId: string): string {
  return `unknowns:${rootPath}:${runtimeId}`;
}

export type UnverifiedDockProps = Omit<AgentTalkPanelProps, keyof ConversationReports> & ConversationReports & { keepKey: string };

/**
 * What a dock of the folder's Unverified conversation gives its panel, for the tool its screen
 * holds: a screen's tool is its own state, so a dock never works out a second one. A dock that
 * reports turns itself calls the reports here too, or answers sent from the other screen stop
 * being followed.
 */
export function useUnverifiedDockProps({ rootPath, runtime, runtimes, onRuntimeChange, mcpServers, sessionEnabled }: {
  rootPath: string | null;
  runtime: VaultAgentRuntime | null;
  runtimes: readonly VaultAgentRuntime[];
  onRuntimeChange: (runtimeId: string) => void;
  mcpServers: unknown[];
  sessionEnabled: boolean;
}): UnverifiedDockProps {
  const runtimeId = runtime?.id ?? '';
  const runtimeLabel = runtime?.label ?? '';
  const keepKey = unverifiedKeepKey(rootPath ?? '', runtimeId);
  const readRequest = useCallback(() => {
    const request = conversationRequests.read(rootPath);
    return request && (request.keepKey === null || request.keepKey === keepKey) ? request : null;
  }, [keepKey, rootPath]);
  const request = useSyncExternalStore(conversationRequests.subscribe, readRequest, () => null);
  const readFirst = useCallback(() => answerTurns.shownFirst(keepKey), [keepKey]);
  const resumeFirst = useSyncExternalStore(answerTurns.subscribe, readFirst, () => null);
  const readSentFrom = useCallback(() => answerTurns.sentFrom(keepKey), [keepKey]);
  const sentFrom = useSyncExternalStore(answerTurns.subscribe, readSentFrom, () => undefined);
  return useMemo(() => ({
    keepKey,
    runtimeId,
    runtimeLabel,
    runtimes,
    onRuntimeChange,
    vaultRoot: rootPath,
    askDoor: DESTINATION_ADDRESS.unverified,
    sentFrom,
    mcpServers,
    sessionEnabled,
    resumeLatest: true,
    resumeFirst,
    openingRequest: request ? { text: request.text, shown: request.shown, nonce: request.nonce } : null,
    turnReadOnly: writingTurn,
    turnOutlivesScreen: outlivesScreen,
    ...answerTurns.reportsOf(keepKey),
  }), [keepKey, mcpServers, onRuntimeChange, request, resumeFirst, rootPath, runtimeId, runtimeLabel, runtimes, sentFrom, sessionEnabled]);
}

/**
 * The one conversation that settles and answers a folder's unverified lines, for the screen that
 * docks it and the one that only sends through it.
 */
export function useUnverifiedConversation(rootPath: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(rootPath);
  const folderId = useVaultSessionIdentityScope();
  const { handle } = useLocalVaultState('handle');
  const folderName = handle?.name ?? '';
  const dockProps = useUnverifiedDockProps({
    rootPath, runtime, runtimes, onRuntimeChange: setRuntimeId, mcpServers, sessionEnabled: route === 'agent',
  });
  const folder = useMemo(() => ({ id: folderId, name: folderName }), [folderId, folderName]);

  /** Sends a request of the docking screen itself; an answer goes through `answerTurns.send`. */
  const ask = useCallback((text: string, shown: string): number => (rootPath === null ? 0 : conversationRequests.ask(rootPath, text, shown).nonce), [rootPath]);
  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    keptPanels.settleRequest(nonce);
    if (rootPath !== null) conversationRequests.drop(rootPath, nonce);
  }, [rootPath]);
  return { route, runtime, runtimes, setRuntimeId, mcpServers, dockProps, folder, ask, withdraw };
}
