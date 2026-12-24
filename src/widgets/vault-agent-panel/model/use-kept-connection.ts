import { useCallback, useState, useSyncExternalStore } from 'react';

import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';

import { conversations } from './conversation-store';

export interface KeptConnection {
  /** Who answers the folder's built-in conversation, while the page must not choose another. */
  provider: ConnectionProvider | null;
  /** A turn runs, an Apply runs or a card waits. */
  atWork: boolean;
  /** The person picks another answerer: the turn ends and its card says so. */
  replace: () => void;
  /** Another conversation is asked for once this one is at rest. */
  letGo: () => void;
}

/**
 * Keeps the page on the connection of a built-in conversation it has seen at work, so that nothing
 * that becomes ready meanwhile ends the turn, cancels its card or takes its answer off the screen.
 */
export function useKeptConnection(folder: string | null): KeptConnection {
  const atWork = useSyncExternalStore(conversations.subscribe, () => folder !== null && conversations.isAtWork(folder), () => false);
  const { accepted, connection } = useSyncExternalStore(conversations.subscribe, () => conversations.read(folder), () => conversations.read(null));
  const [keptIn, setKeptIn] = useState<string | null>(null);
  if (atWork && keptIn !== folder) setKeptIn(folder);
  const provider = accepted && (atWork || (folder !== null && keptIn === folder)) ? connection?.provider ?? null : null;
  const replace = useCallback(() => {
    if (folder) conversations.withdraw(folder, 'answerer');
  }, [folder]);
  const letGo = useCallback(() => setKeptIn(null), []);
  return { provider, atWork, replace, letGo };
}
