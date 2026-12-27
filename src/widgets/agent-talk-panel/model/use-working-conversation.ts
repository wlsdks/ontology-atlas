import { useCallback, useSyncExternalStore } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { sameDoor } from '@/shared/lib/agent-chat/open-where-waiting';

import { keptPanels } from './kept-panels';

/**
 * The conversation at work in this folder, or on a fix of it, by its key, also while no screen draws
 * it; the map's before another screen's. Null for an agent at work outside this app.
 */
export function useWorkingConversation(folderRoot: string | null): string | null {
  const read = useCallback(() => {
    const working = keptPanels.read().filter(({ busy, props }) => busy && (props.vaultRoot === folderRoot || props.fixId));
    const onMap = working.findLast(({ props }) => props.askDoor && sameDoor(props.askDoor, DESTINATION_ADDRESS.map));
    return (onMap ?? working.at(-1))?.key ?? null;
  }, [folderRoot]);
  return useSyncExternalStore(keptPanels.subscribe, read, () => null);
}
