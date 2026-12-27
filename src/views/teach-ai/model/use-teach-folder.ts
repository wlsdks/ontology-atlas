import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { talkProgramOf } from '@/features/agent-talk';
import { afterRest } from '@/shared/lib/scheduling/delays';
import { useVaultAgentRuntime } from '@/widgets/agent-talk-panel';

import { teachFolderAt } from './open-folder';

const NO_SERVERS: unknown[] = [];

/** A burst of changes to the folder is read once, this long after its last. */
const SETTLE_MS = 300;

/** The agent program a run goes to: the first one here that can take a quiet turn, whatever the chat holds. */
export interface TeachAgent {
  state: 'checking' | 'ready' | 'missing';
  name: string;
  /** Its program, `null` while none is ready. */
  id: string | null;
  /** What a conversation with it is connected to; a run of the page has no tools. */
  mcpServers: unknown[];
}

/** The open folder's jobs and the work on them, read when the page opens and after the folder changed. */
export function useTeachFolder(rootPath: string, folderStamp: unknown) {
  const folder = teachFolderAt(rootPath);
  const state = useSyncExternalStore(folder.subscribe, folder.get);
  const { route, runtime, runtimes, mcpServers } = useVaultAgentRuntime(rootPath);
  const usable = route === 'agent' ? runtimes.find(({ id }) => talkProgramOf(id) === 'claude-code') ?? null : null;
  const agent: TeachAgent = {
    state: usable ? 'ready' : route === 'checking' ? 'checking' : 'missing',
    name: usable?.label ?? '',
    id: usable?.id ?? null,
    // They are put together for the program the chats use; another one is handed none.
    mcpServers: usable?.id === runtime?.id ? mcpServers : NO_SERVERS,
  };

  const runtimeId = agent.id;
  useEffect(() => {
    // Kept while a returning page looks for it again: a run goes on meanwhile.
    if (route !== 'checking') folder.handTo(runtimeId);
  }, [folder, route, runtimeId]);

  // Before the first paint: a job asked for elsewhere is open in it.
  useLayoutEffect(() => void folder.arrive(), [folder]);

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
