import { Bot } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { agentOf, hasItsMark, plainAgentOf } from '@/shared/lib/started-work/task-agents';
import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { OtherAgentMark } from '@/shared/ui/marks/service-marks/other-agent-mark';

/** What a task's agent is called, by the word that starts it. */
export function useTaskAgentName(): (program: string) => string {
  const t = useTranslations('workStatus.tool');
  return (program) => {
    const agent = agentOf(program);
    return agent === null ? (plainAgentOf(program)?.name ?? program) : t(agent.tool);
  };
}

type Size = 'line' | 'control';

/** An agent of the Work screen: by its maker's mark where that may stand here, else by a plain one. */
export function WorkAgentMark({ tool, size = 'line' }: { tool: RunningTool | null; size?: Size }) {
  if (tool !== null && (tool === 'atlas' || hasItsMark(tool))) return <AgentMark tool={tool} size={size} />;
  // As large and as strong as a maker's mark, whatever a menu or a button does to the icons in it.
  return <span aria-hidden className={cn('flex-none text-[color:var(--color-text-secondary)]', size === 'line' ? 'size-3.25' : 'size-4')}><Bot className="size-full" /></span>;
}

/** `WorkAgentMark` for who works on a task. */
export function TaskAgentMark({ program, size }: { program: string; size?: Size }) {
  if (plainAgentOf(program)) return <OtherAgentMark id={program} size={size} />;
  return <WorkAgentMark tool={agentOf(program)?.tool ?? null} size={size} />;
}
