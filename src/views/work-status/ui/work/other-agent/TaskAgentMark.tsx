import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { OtherAgentMark } from '@/shared/ui/marks/service-marks/other-agent-mark';

/** Whom a task was given to. `seen`: the agent that runs in its folder now, where the session list names one. */
export function TaskAgentMark({ task, seen = 'claudeCode', size = 'line' }: { task: Pick<StartedTask, 'otherAgent'> | null; seen?: RunningTool; size?: 'line' | 'control' }) {
  return task?.otherAgent ? <OtherAgentMark id={task.otherAgent.id} size={size} /> : <AgentMark tool={seen} size={size} />;
}
