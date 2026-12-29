import type { StartedTask, TaskTerminal } from '@/shared/lib/started-work/started-work-link';

/**
 * `starts` until Claude Code's own list names its session: it loads, or asks whether to trust the folder.
 * `runs` where that list does not say, so nothing is known but that its program is there.
 */
export type AgentDoing = 'starts' | 'runs' | 'works' | 'rests';

export const runsAgent = (terminal: TaskTerminal): boolean =>
  terminal.isRunning && terminal.agent !== null && terminal.agent.is !== 'ended' && terminal.agent.is !== 'notFound';

/** Where the task's agent is answered: the terminal it runs in, else the last it ran in. */
export const agentTerminalOf = ({ terminals }: StartedTask): TaskTerminal | null =>
  terminals.findLast(runsAgent) ?? terminals.findLast(({ kind }) => kind === 'claude') ?? null;

/** The agent was started and none runs any more. */
export const hasEnded = ({ phase, terminals }: StartedTask): boolean => phase.is === 'ready' && !terminals.some(runsAgent);
