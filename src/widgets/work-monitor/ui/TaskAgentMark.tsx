import { Bot } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { agentOf } from '@/shared/lib/started-work/task-agents';
import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What a task's agent is called, by the word that starts it. */
export function useTaskAgentName(): (program: string) => string {
  const t = useTranslations('workStatus.tool');
  return (program) => {
    const agent = agentOf(program);
    return agent === null ? program : t(agent.tool);
  };
}

type Size = 'line' | 'control';

/** An agent of the Work screen: by its maker's mark where that may stand here, else by a plain one. */
export function WorkAgentMark({ tool, size = 'line' }: { tool: RunningTool | null; size?: Size }) {
  if (tool === 'atlas' || (tool !== null && AGENT_PROGRAMS.some((agent) => agent.tool === tool && agent.hasItsMark))) return <AgentMark tool={tool} size={size} />;
  return <Bot size={size === 'line' ? ICON_SIZE.md : ICON_SIZE.lg} aria-hidden className="flex-none" />;
}

/** `WorkAgentMark` for who works on a task. */
export function TaskAgentMark({ program, size }: { program: string; size?: Size }) {
  return <WorkAgentMark tool={agentOf(program)?.tool ?? null} size={size} />;
}
