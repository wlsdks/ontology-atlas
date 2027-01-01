import type { AgentWorkProjection } from './agent-work-projection';

/** Planning alone is no evidence that anything was read, so a read needs the name of an Atlas operation that reads. */
const READ_TOOL =
  /(?:connection_info|list_|get_|find_|query_|validate|workspace_brief|agent_brief|health|overview|components|growth_plan)/i;

export function isVerifiedRead(work: AgentWorkProjection): boolean {
  return work.mode === 'live' && work.lastTool !== null && READ_TOOL.test(work.lastTool);
}

export function isVerifiedCompletion(work: AgentWorkProjection): boolean {
  return work.mode === 'completed' && work.updatedAt !== null;
}
