import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { isMappingActive, isRunActive, isScheduledActive, isTurnActive, workRuns } from '@/features/work-run';
import { folderHolds, folderWriter } from '@/shared/lib/agent-chat/folder-holds';
import { subscribeToOpenUndoTurns, undoTurnOpenIn } from '@/shared/lib/agent-undo';

import type { FolderBusy } from '../folder-busy';
import { folderBusyOf, keptHolder, keptPanels, restsWithCommand } from '../kept-panels';
import { useLookAgain } from '../use-look-again';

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

/** A command, or perhaps one, that another conversation of the folder started and that ends with its agent. */
export interface LeftCommand extends FolderBusy {
  work: 'running' | 'perhaps';
}

const isLeftCommand = (busy: FolderBusy | null): busy is LeftCommand => busy?.work === 'running' || busy?.work === 'perhaps';

/** One away gives the folder up; one on show keeps it only while a command it left goes on. */
const holderBefore = (keepKey: string, rootPath: string | null) => keptHolder(keepKey, rootPath) ?? restsWithCommand(keepKey, rootPath);

/**
 * What an answer sent through the conversation `keepKey` would have to end: the folder has one agent.
 * No agent works meanwhile, so everything else in the folder stays `free`.
 */
export function leftCommandIn(rootPath: string | null, keepKey: string): LeftCommand | null {
  const busy = folderBusyOf(holderBefore(keepKey, rootPath));
  return isLeftCommand(busy) ? busy : null;
}

/** `isAnswering`: the person has written an answer to send there, so an agent at rest in the folder gives way or says why not. */
export function useLeftCommand(rootPath: string | null, keepKey: string, isAnswering: boolean): LeftCommand | null {
  useEffect(() => (isAnswering && rootPath ? keptPanels.wantFolder(keepKey, rootPath) : undefined), [isAnswering, keepKey, rootPath]);
  const holder = useSyncExternalStore(keptPanels.subscribe, () => holderBefore(keepKey, rootPath), () => null);
  const busy = folderBusyOf(holder);
  const left = isLeftCommand(busy) ? busy : null;
  useLookAgain(left?.look);
  return left;
}
