import { lazy, useState } from 'react';

import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

import type { SubagentRow, SubagentsNow } from '../../../model/work/subagents';
import type { AgentTalk } from './use-agent-talk';
import { useSubagents } from './use-subagents';

const SubagentRecord = lazy(() => import('./SubagentRecord'));

/** The record of the subagent that was pressed. The next turn takes it from the list, and what is being read stays. */
export function SubagentStage({ subagent, agentTalk, now, folder, nowMs, onClose }: { subagent: string; agentTalk: AgentTalk; now: SubagentsNow; folder: string; nowMs: number; onClose: () => void }) {
  const { rows } = useSubagents(agentTalk, now);
  const listed = rows.find(({ id }) => id === subagent) ?? null;
  const [last, setLast] = useState<SubagentRow | null>(listed);
  if (listed !== null && listed !== last) setLast(listed);
  const row: SubagentRow | null = listed ?? (last && { ...last, does: 'done' });
  const { of, talk, place } = agentTalk;
  if (!row || !of || !talk) return null;
  return (
    <SilentSuspense>
      <SubagentRecord of={of} folder={folder} talk={talk} row={{ ...row, id: subagent }} place={place} nowMs={nowMs} onClose={onClose} />
    </SilentSuspense>
  );
}
