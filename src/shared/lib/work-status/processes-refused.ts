import type { Why } from '@/shared/contract/reading';
import type { WorkStatusSnapshot } from './tauri-work-status';

/** Why a system Atlas can ask for its processes did not tell them this time. */
export type ProcessesUnread = Exclude<Why, 'no-source'>;

/** Why no row of `snapshot` says who works, nor that nobody does; `null` when its rows are read, or when this system never tells. */
export const whyProcessesUnread = (snapshot: Pick<WorkStatusSnapshot, 'agentProcessesRead'> | null): ProcessesUnread | null => {
  const read = snapshot?.agentProcessesRead;
  return read?.kind === 'unknown' && read.why !== 'no-source' ? read.why : null;
};

export const areProcessesRefused = (snapshot: Pick<WorkStatusSnapshot, 'agentProcessesRead'> | null): boolean => whyProcessesUnread(snapshot) !== null;
