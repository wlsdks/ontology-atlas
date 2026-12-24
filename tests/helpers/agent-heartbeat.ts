import type { AgentActivityStatus } from '@/entities/vault-session';
import type { Heartbeat } from '@/shared/contract/vault';

export const NO_HEARTBEAT: AgentActivityStatus = { kind: 'absent' };

/** An agent editing, whose heartbeat still says something of now unless `stale`. */
export function heartbeatStatus(told: Partial<Heartbeat> = {}, stale = false): AgentActivityStatus {
  const updatedAt = told.updatedAt ?? new Date(Date.now() - 1_000).toISOString();
  return {
    kind: 'written',
    stale,
    heartbeat: {
      agent: 'claude-code', state: 'editing', summary: 'working', concept: null, files: [], nextStep: null, lastTool: null, byAtlas: false,
      updatedAt, staleAt: new Date(Date.parse(updatedAt) + 5 * 60_000).toISOString(), ...told,
    },
  };
}
