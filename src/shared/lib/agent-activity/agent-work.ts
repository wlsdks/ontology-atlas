import type { AgentWork, WorkDecision } from '@/shared/contract/vault';

/** What the agents in the app asked to write, as Rust tells it; `unreadable` is not "nothing asked". */
export type AgentWorkRead = AgentWork | { kind: 'unreadable' };

export const NO_AGENT_WORK: AgentWorkRead = Object.freeze({ kind: 'absent' });

const NO_DECISIONS: WorkDecision[] = [];

export function workDecisionsOf(work: AgentWorkRead): WorkDecision[] {
  return work.kind === 'read' ? work.decisions : NO_DECISIONS;
}
