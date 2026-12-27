import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { AgentTalkPanelProps } from '@/widgets/agent-talk-panel';

import { filesNamedBy, firstMapRuns, type FirstMapRun } from './first-map-run';

/** Only calls that read are followed: a write names a file nobody is reading. */
const WRITING_KINDS = new Set(['edit', 'delete', 'move', 'execute']);

type Reports = Required<Pick<AgentTalkPanelProps, 'onTurnWorkChange' | 'onTurnToolActivityChange' | 'onTurnEnded' | 'onTurnStopChange'>>;

/**
 * What the Map's conversation reports of the turn `buildFromCodePrompt` writes, and only of that
 * one: a question asked on an empty folder is no first map. Everything goes to the store, never to
 * this screen, because the conversation keeps reporting after the person has left the Map.
 */
function reportsFor(folder: string, project: string): Reports {
  let isFirstMap = false;
  let stop: (() => void) | null = null;
  return {
    onTurnWorkChange(work) {
      if (work === null) {
        firstMapRuns.pause(folder);
        return;
      }
      isFirstMap = work.buildStep !== undefined;
      if (!isFirstMap) return;
      firstMapRuns.goOn(folder, { asking: work.asking, stopping: work.stopping ?? false }, Date.now());
      firstMapRuns.stopWith(folder, stop);
    },
    onTurnToolActivityChange(activity) {
      if (activity === null || !isFirstMap || WRITING_KINDS.has(activity.toolKind ?? '')) return;
      firstMapRuns.name(folder, filesNamedBy(activity.rawInput, project));
    },
    onTurnStopChange(next) {
      stop = next;
      if (isFirstMap) firstMapRuns.stopWith(folder, next);
    },
    onTurnEnded({ ended }) {
      if (!isFirstMap) return;
      isFirstMap = false;
      firstMapRuns.end(folder, ended === 'stopped' ? 'stopped' : 'without-a-map');
    },
  };
}

export function useFirstMapRun({ folder, project, conceptCount }: {
  /** The opened folder, by which the run is kept. */
  folder: string | null;
  /** The folder the agent reads: the project a map stands in, or the opened folder. */
  project: string | null;
  conceptCount: number;
}): { run: FirstMapRun | null; reports: Reports | null } {
  const run = useSyncExternalStore(firstMapRuns.subscribe, () => firstMapRuns.read(folder), () => null);
  const reports = useMemo(() => (folder === null || project === null ? null : reportsFor(folder, project)), [folder, project]);
  // Once a concept stands, how the run went is the conversation's to tell; an emptied map starts afresh.
  // `run` too: the turn goes on after its first concept, and its next report opens the run again.
  useEffect(() => {
    if (folder !== null && conceptCount > 0 && run !== null) firstMapRuns.forget(folder);
  }, [conceptCount, folder, run]);
  return { run, reports };
}
