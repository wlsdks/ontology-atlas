import type { AgentStanding, TaskAsk } from '@/shared/contract/task-asks';
import type { GoingOn, GoingOnStands } from '@/shared/lib/navigation/running-things';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, rowNameOf, runsAgent } from '@/widgets/work-monitor';

export interface RunsNow {
  tasks: readonly StartedTask[];
  /** The terminals in which nothing runs, as far as it was asked. */
  idle: ReadonlySet<string>;
  standings: Readonly<Record<string, AgentStanding>>;
  asks: readonly Pick<TaskAsk, 'terminal' | 'askedAt'>[];
  /** The terminals of the projects' own folders in which something runs. */
  inProjects: readonly { id: string; name: string }[];
}

const FIRST: readonly GoingOnStands[] = ['waits', 'works', 'runs', 'rests'];

/** One that was not heard yet may be at work. */
function standsOf(standing: AgentStanding | undefined, isAsked: boolean): GoingOnStands {
  if (isAsked) return 'waits';
  switch (standing?.stands) {
    case 'asks':
    case 'asks-elsewhere':
      return 'waits';
    case 'works':
    case 'answered':
      return 'works';
    case undefined:
    case 'unknown':
      return 'runs';
    default:
      return standing?.hears === 'not-yet' ? 'runs' : 'rests';
  }
}

/** What could go on without Atlas, who waits for the person first: a task by its agent, else by a program in its terminals. */
export function goingOnOf({ tasks, idle, standings, asks, inProjects }: RunsNow): GoingOn[] {
  const rows = tasks.flatMap((task): GoingOn[] => {
    const name = rowNameOf({ kind: 'task', key: task.id, task, session: null, here: [] });
    const terminal = agentTerminalOf(task);
    if (terminal && runsAgent(terminal)) {
      const ask = asks.find((one) => one.terminal === terminal.id);
      const stands = standsOf(standings[terminal.id], ask !== undefined);
      return [{ key: task.id, name, stands, waitsSinceMs: ask?.askedAt ? Date.parse(ask.askedAt) : null }];
    }
    const runs = task.terminals.some(({ id, isRunning }) => isRunning && !idle.has(id));
    return runs ? [{ key: task.id, name, stands: 'runs', waitsSinceMs: null }] : [];
  });
  const all = [...rows, ...inProjects.map(({ id, name }): GoingOn => ({ key: id, name, stands: 'runs', waitsSinceMs: null }))];
  return all.sort((one, other) => FIRST.indexOf(one.stands) - FIRST.indexOf(other.stands));
}
