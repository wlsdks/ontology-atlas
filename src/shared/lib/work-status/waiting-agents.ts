import { useSyncExternalStore } from 'react';

import type { WaitingAgentsNow } from '@/shared/contract/waiting-agents';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

const NOBODY: WaitingAgentsNow = { repositories: [] };

let heard = NOBODY;
let close: (() => void) | null = null;
const readers = new Set<() => void>();

function tell(now: WaitingAgentsNow) {
  heard = now;
  for (const reader of readers) reader();
}

function subscribe(reader: () => void): () => void {
  readers.add(reader);
  close ??= openStream('waiting_agents', {}, { onSnapshot: tell, onItem: tell, onFailed: () => tell(NOBODY) });
  return () => {
    readers.delete(reader);
    if (readers.size > 0) return;
    close?.();
    close = null;
    heard = NOBODY;
  };
}

/** Who waits in each repository, as the menu bar knows it: it asks for no list. Nobody where nothing watches. */
export const useWaitingAgents = (): WaitingAgentsNow => useSyncExternalStore(subscribe, () => heard, () => NOBODY);
