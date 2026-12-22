import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import type { AcpChatPanelProps } from '../../ui/chat-panel/chat-panel-props';
import { useVaultAgentRuntime } from '../use-vault-agent-runtime';
import { answerTurns } from './answer-turn-store';
import { conversationRequests } from './conversation-request';

/** Every turn here may write; the conversation's undo covers what it changed. */
const writingTurn = () => false;
/** So another dock of the folder waits for the turn instead of ending it. */
const outlivesScreen = () => true;

/**
 * The one conversation that settles and answers a folder's unverified lines, for the screen that
 * docks it and the one that only sends through it. A docking screen spreads `dockProps` into its
 * panel; where it reports a turn itself, it calls the report in `dockProps` too, or answers sent
 * from the other screen stop being followed.
 */
export function useUnverifiedConversation(rootPath: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(rootPath);
  const folderId = useVaultSessionIdentityScope();
  const { handle } = useLocalVaultState('handle');
  const folderName = handle?.name ?? '';
  const runtimeId = runtime?.id ?? '';
  const runtimeLabel = runtime?.label ?? '';
  const keepKey = `unknowns:${rootPath ?? ''}:${runtimeId}`;
  const readRequest = useCallback(() => {
    const request = conversationRequests.read(rootPath);
    return request && (request.keepKey === null || request.keepKey === keepKey) ? request : null;
  }, [keepKey, rootPath]);
  const request = useSyncExternalStore(conversationRequests.subscribe, readRequest, () => null);

  const dockProps = useMemo<AcpChatPanelProps & { keepKey: string }>(() => ({
    keepKey,
    runtimeId,
    runtimeLabel,
    runtimes,
    onRuntimeChange: setRuntimeId,
    vaultRoot: rootPath,
    askDoor: DESTINATION_ADDRESS.unverified,
    mcpServers,
    sessionEnabled: route === 'agent',
    resumeLatest: true,
    openingRequest: request ? { text: request.text, nonce: request.nonce } : null,
    turnReadOnly: writingTurn,
    turnOutlivesScreen: outlivesScreen,
    ...answerTurns.reportsOf(keepKey),
  }), [keepKey, mcpServers, request, rootPath, route, runtimeId, runtimeLabel, runtimes, setRuntimeId]);
  const folder = useMemo(() => ({ id: folderId, name: folderName }), [folderId, folderName]);

  /** Sends a request of the docking screen itself; an answer goes through `answerTurns.send`. */
  const ask = useCallback((text: string): number => (rootPath === null ? 0 : conversationRequests.ask(rootPath, text).nonce), [rootPath]);
  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    if (rootPath !== null) conversationRequests.drop(rootPath, nonce);
  }, [rootPath]);
  return { route, runtime, runtimes, setRuntimeId, dockProps, folder, ask, withdraw };
}
