import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { gigabytes } from './units';

export interface BarPart {
  /** `null`: every program outside sessions. */
  session: MonitorSession | null;
  from: number;
  amount: number;
}

export interface ResourceBarRead {
  total: number;
  /** By session number, then what no session holds; together the computer's own figure. */
  parts: readonly BarPart[];
  used: number;
}

function barOf(sessions: readonly MonitorSession[], used: number, total: number, held: (session: MonitorSession) => number): ResourceBarRead {
  const parts: BarPart[] = [];
  let from = 0;
  const add = (session: MonitorSession | null, amount: number) => {
    if (amount <= 0) return;
    parts.push({ session, from, amount });
    from += amount;
  };
  // A session's own figure is counted another way than the computer's, so together they may pass it.
  for (const session of sessions) add(session, Math.min(held(session), used - from));
  add(null, used - from);
  return { total, parts, used };
}

/** `null` until macOS gives a cores figure, which its first sample does not carry. */
export function coresBarOf(sample: LoadRead, sessions: readonly MonitorSession[]): ResourceBarRead | null {
  if (!sample.mac || sample.mac.cpuCores === null) return null;
  return barOf(sessions, sample.mac.cpuCores, sample.mac.coreCount, ({ agent }) => (agent.pid === null ? 0 : (sample.sessions[agent.pid]?.cpuCores ?? 0)));
}

export function memoryBarOf(sample: LoadRead, sessions: readonly MonitorSession[]): ResourceBarRead | null {
  if (!sample.mac) return null;
  return barOf(sessions, gigabytes(sample.mac.memoryUsedBytes), gigabytes(sample.mac.memoryTotalBytes), ({ agent }) =>
    agent.pid === null ? 0 : gigabytes(sample.sessions[agent.pid]?.memoryBytes ?? 0));
}
