import { useEffect, useRef, useSyncExternalStore } from 'react';

import { canTakeQuietTurn } from '@/features/acp-session';
import { afterRest } from '@/shared/lib/scheduling/delays';
import { useVaultAgentRuntime } from '@/widgets/acp-chat-panel';

import { teachFolderAt } from './open-folder';

/** A burst of changes to the folder is read once, this long after its last. */
const SETTLE_MS = 300;

/** The agent program a run goes to: the first one here that can take a quiet turn, whatever the chat holds. */
export interface TeachAgent {
  state: 'checking' | 'ready' | 'missing';
  name: string;
}

/** The open folder's jobs and the work on them, read when the page opens and after the folder changed. */
export function useTeachFolder(rootPath: string, folderStamp: unknown) {
  const folder = teachFolderAt(rootPath);
  const state = useSyncExternalStore(folder.subscribe, folder.get);
  const { route, runtimes } = useVaultAgentRuntime(rootPath, { connectors: false });
  const usable = route === 'agent' ? runtimes.find(({ id }) => canTakeQuietTurn(id)) ?? null : null;
  const agent: TeachAgent = {
    state: usable ? 'ready' : route === 'checking' ? 'checking' : 'missing',
    name: usable?.label ?? '',
  };

  const runtimeId = usable?.id ?? null;
  useEffect(() => {
    // Kept while a returning page looks for it again: a run goes on meanwhile.
    if (route !== 'checking') folder.handTo(runtimeId);
  }, [folder, route, runtimeId]);

  useEffect(() => void folder.arrive(), [folder]);

  const seen = useRef(folderStamp);
  useEffect(() => {
    if (seen.current === folderStamp) return undefined;
    return afterRest(() => {
      seen.current = folderStamp;
      void folder.reread();
    }, SETTLE_MS);
  }, [folder, folderStamp]);

  return { folder, state, agent };
}
