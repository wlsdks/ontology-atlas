import type { WorkStatusSnapshot } from './tauri-work-status';

/** Whether the system was asked for its processes and did not tell: no row of `snapshot` says who works, nor that nobody does. */
export const areProcessesRefused = (snapshot: Pick<WorkStatusSnapshot, 'agentProcessesRead'> | null): boolean =>
  snapshot?.agentProcessesRead?.kind === 'unknown' && snapshot.agentProcessesRead.why === 'refused';
