import type { SubagentsNow } from '../../../model/work/subagents';
import type { AgentTalk } from '../talk/use-agent-talk';
import { useSubagents } from '../talk/use-subagents';
import { SubagentsCard, type SubagentsCardProps } from './SubagentsCard';

/** The subagents of the open task's agent. Its steps draw this card again and not the screen. */
export function TaskSubagents({ agentTalk, now, isAtWork, ...card }: Omit<SubagentsCardProps, 'rows' | 'place'> & { agentTalk: AgentTalk; now: SubagentsNow }) {
  const { rows, isTurnOpen } = useSubagents(agentTalk, now);
  return <SubagentsCard rows={rows} isAtWork={isAtWork || isTurnOpen} place={agentTalk.place} {...card} />;
}
