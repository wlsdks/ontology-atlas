import type { Heartbeat, HeartbeatRead } from '@/shared/contract/vault';

export const AGENT_ACTIVITY_RELATIVE_PATH = '.ontology-atlas/agent-activity.json';

/** What the vault says of an agent at work in it (`src-tauri/crates/vault-records/src/heartbeat.rs`). */
export type AgentActivityStatus =
  | Exclude<HeartbeatRead, { kind: 'written' }>
  | { kind: 'unreadable' }
  /** `stale`: its time was up when it was read, or the app that wrote it has closed, so it says nothing of now. */
  | { kind: 'written'; heartbeat: Heartbeat; stale: boolean };

export const NO_AGENT_ACTIVITY: AgentActivityStatus = Object.freeze({ kind: 'absent' });

export function agentActivityStatusOf(told: HeartbeatRead | { kind: 'unreadable' }, nowMs = Date.now(), appStartedMs = performance.timeOrigin): AgentActivityStatus {
  if (told.kind !== 'written') return told;
  const { byAtlas, updatedAt, staleAt } = told.heartbeat;
  const writtenByClosedApp = byAtlas && Date.parse(updatedAt) < appStartedMs;
  return { ...told, stale: writtenByClosedApp || nowMs > Date.parse(staleAt) };
}

/** The heartbeat while it says something of now. */
export function freshHeartbeat(status: AgentActivityStatus | null | undefined): Heartbeat | null {
  return status?.kind === 'written' && !status.stale ? status.heartbeat : null;
}

/** An in-app turn on this folder is running: the app writes the heartbeat as it starts and marks it complete as it ends. */
export function isAgentTurnRunning(status: AgentActivityStatus): boolean {
  const beat = freshHeartbeat(status);
  return beat !== null && beat.state !== 'complete';
}
