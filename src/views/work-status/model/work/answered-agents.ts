import type { AgentStanding } from '@/shared/contract/task-asks';
import { agentTerminalOf, type WorkRow } from '@/widgets/work-monitor';

/** The agent terminals whose conversation holds an answer, as heard of the agent or as the session list tells: there only an answer names a model. */
export const answeredAgentsOf = (rows: readonly WorkRow[], standings: Readonly<Record<string, AgentStanding | undefined>>): string[] =>
  rows.flatMap((row) => {
    const agent = row.kind === 'task' ? agentTerminalOf(row.task) : null;
    return agent && (standings[agent.id]?.stands === 'answered' || row.session?.agent.model != null) ? [agent.id] : [];
  });
