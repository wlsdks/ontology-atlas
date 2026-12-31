import type { StartedTask, TaskTerminal, TerminalSize } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, hasEnded } from '@/widgets/work-monitor';

export const SIZE_BEFORE_SHOWN: TerminalSize = { cols: 100, rows: 30 };

/**
 * The terminals beside the agent: those the person opened for commands, after any that Claude Code left and
 * a program may still run in.
 */
export function plainTerminalsOf(task: StartedTask): TaskTerminal[] {
  const stage = stageTerminalOf(task);
  const beside = task.terminals.filter((terminal) => terminal !== stage);
  return [...beside.filter(({ kind }) => kind === 'claude'), ...beside.filter(({ kind }) => kind === 'shell')];
}

/** The one of them whose tab is chosen; `null` while the agent's is. */
export const shownPlainOf = (task: StartedTask, shown: Readonly<Record<string, string>>): TaskTerminal | null => plainTerminalsOf(task).find(({ id }) => id === shown[task.id]) ?? null;

/** The one that stands large beside the list: the agent's, or the person's own first where they asked for a terminal alone. */
export const stageTerminalOf = (task: StartedTask): TaskTerminal | null => agentTerminalOf(task) ?? (task.isWithoutAgent ? (task.terminals[0] ?? null) : null);

/** Whether something of the task would end with it, so that End has something to do: also the question whose account opens. */
export const isOpen = (task: StartedTask): boolean => task.phase.is === 'making' || task.account?.check?.is === 'running' || task.terminals.some(({ isRunning }) => isRunning);

/** Whether a press goes on with its agent. Where the person asked for a terminal alone there is none to go on with. */
export const canGoOn = (task: StartedTask): boolean => hasEnded(task) && task.canContinue && !task.isWithoutAgent;
