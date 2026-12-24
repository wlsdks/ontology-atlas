import { useEffect, useRef, useSyncExternalStore } from 'react';

import { quietTurnSaving } from '@/features/acp-session';
import { afterRest } from '@/shared/lib/scheduling/delays';
import { useVaultAgentRuntime } from '@/widgets/acp-chat-panel';

import { teachFolderAt } from './open-folder';

/** A burst of changes to the folder is read once, this long after its last. */
const SETTLE_MS = 300;

/** The agent program a run goes to, as the chat chose it. */
export interface TeachAgent {
  state: 'checking' | 'ready' | 'missing';
  name: string;
  /** The program keeps the conversation on this computer, as far as Atlas knows. */
  keepsConversation: boolean;
}

/** The open folder's jobs and the work on them, read when the page opens and after the folder changed. */
export function useTeachFolder(rootPath: string, folderStamp: unknown) {
  const folder = teachFolderAt(rootPath);
  const state = useSyncExternalStore(folder.subscribe, folder.get);
  const { route, runtime } = useVaultAgentRuntime(rootPath, { connectors: false });
  const usable = route === 'agent' ? runtime : null;
  const agent: TeachAgent = {
    state: usable ? 'ready' : route === 'checking' ? 'checking' : 'missing',
    name: usable?.label ?? '',
    keepsConversation: usable !== null && quietTurnSaving(usable.id) === 'not-known',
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
