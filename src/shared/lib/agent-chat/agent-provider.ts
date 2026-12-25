import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

/** Who runs the model behind an agent: the company that receives what the agent reads. Null for an agent whose provider Atlas does not know; the screen then says "the AI service it uses". */
export function agentProvider(runtimeId: string | null | undefined): string | null {
  return AGENT_PROGRAMS.find(program => program.id === runtimeId)?.provider ?? null;
}
