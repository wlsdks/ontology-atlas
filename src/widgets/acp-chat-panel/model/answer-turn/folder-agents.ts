import { useCallback, useSyncExternalStore } from 'react';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { isMappingActive, isRunActive, isScheduledActive, isTurnActive, workRuns } from '@/features/work-run';
import { folderHolds, folderWriter } from '@/shared/lib/agent-chat/folder-holds';
import { subscribeToOpenUndoTurns, undoTurnOpenIn } from '@/shared/lib/agent-undo';

import { keptPanels } from '../kept-panels';

/** Whether an answer may be sent in a folder: `stopped` is an agent waiting for the person's permission. */
export type FolderAgents = 'free' | 'working' | 'stopped';

/** Runs name the open folder by its session identity, a mapping run by its root path. */
function runWorks(rootPath: string): boolean {
  const { runs, folder, folderRoot } = workRuns.read();
  for (const entry of runs.values()) {
    if (entry.kind === 'mapping') {
      if (entry.run.folder === rootPath && isMappingActive(entry.run)) return true;
      continue;
    }
    if (folderRoot !== rootPath || entry.run.folder !== folder) continue;
    if (entry.kind === 'scheduled' && isScheduledActive(entry.run)) return true;
    if (entry.kind === 'turn' && isTurnActive(entry.run)) return true;
    if (entry.kind === 'check' && isRunActive(entry.run)) return true;
  }
  return false;
}

/**
 * What Atlas's agents do in this folder, from every place one can run:
 * - a docked conversation, seated or parked: `keptPanels`, and a mapping run between its requests;
 * - one stopped on a permission card, a map investigation (which no keeper holds) included: `chatWaits`;
 * - a scheduled run, which has a session of its own and no panel: `workRuns`;
 * - the API-key conversation and a working investigation: `folderHolds`, and the undo turn each opens.
 */
export function folderAgents(rootPath: string | null): FolderAgents {
  if (rootPath === null) return 'free';
  for (const wait of chatWaits.read().values()) if (wait.folderRoot === rootPath) return 'stopped';
  const busy = keptPanels.read().filter((panel) => panel.busy && panel.props.vaultRoot === rootPath);
  if (busy.some((panel) => panel.waiting)) return 'stopped';
  const writer = folderWriter('', rootPath);
  if (writer?.waiting) return 'stopped';
  return busy.length > 0 || writer || runWorks(rootPath) || undoTurnOpenIn(rootPath) ? 'working' : 'free';
}

function subscribe(listener: () => void): () => void {
  const stops = [
    keptPanels.subscribe(listener), chatWaits.subscribe(listener), workRuns.subscribe(listener), folderHolds.subscribe(listener), subscribeToOpenUndoTurns(listener),
  ];
  return () => stops.forEach((stop) => stop());
}

export function useFolderAgents(rootPath: string | null): FolderAgents {
  const read = useCallback(() => folderAgents(rootPath), [rootPath]);
  return useSyncExternalStore(subscribe, read, () => 'free');
}
