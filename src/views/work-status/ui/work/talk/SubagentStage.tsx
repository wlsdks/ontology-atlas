import { lazy, useEffect, useState, useSyncExternalStore } from 'react';

import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

import { hearingOf } from '../../../model/talk/talk-place';
import type { SubagentRow, SubagentsNow } from '../../../model/work/subagents';
import type { AgentTalk } from './use-agent-talk';
import { useSubagents } from './use-subagents';

const NOTHING_TO_HEAR = () => () => {};
const SubagentRecord = lazy(() => import('./SubagentRecord'));

/** The record of the subagent that was pressed. The next turn takes it from the list, and what is being read stays. */
export function SubagentStage({ subagent, agentTalk, now, folder, nowMs, onClose }: { subagent: string; agentTalk: AgentTalk; now: SubagentsNow; folder: string; nowMs: number; onClose: () => void }) {
  const { rows } = useSubagents(agentTalk, now);
  const listed = rows.find(({ id }) => id === subagent) ?? null;
  const [last, setLast] = useState<SubagentRow | null>(listed);
  if (listed !== null && listed !== last) setLast(listed);
  const row: SubagentRow | null = listed ?? (last && { ...last, does: 'done' });
  const { of, talk, place } = agentTalk;
  // Its rows come with the first word of the conversation; before that nothing is gone.
  const isUntold = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, () => talk !== null && hearingOf(talk.read()) === null);
  const isGone = !isUntold && (!row || !of || !talk);
  // An open record keeps the keys from the terminal under it, so one with nothing to show closes.
  useEffect(() => {
    if (isGone) onClose();
  }, [isGone, onClose]);
  if (!row || !of || !talk) return null;
  return (
    <SilentSuspense>
      <SubagentRecord of={of} folder={folder} talk={talk} row={{ ...row, id: subagent }} place={place} nowMs={nowMs} onClose={onClose} />
    </SilentSuspense>
  );
}
