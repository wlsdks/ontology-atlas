import { useEffect, useMemo, useRef, useState } from 'react';

import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { repositoryRootOf } from '../../model/use-work-status';
import { useLastSamples } from './use-last-samples';

/** Programs wait this long for the sessions, so that both land at once. */
export const SESSIONS_AWAITED_MS = 1500;

/** What a screen showed when it was left. It names programs, so it goes as soon as a hidden page's names do. */
interface LeftReading {
  root: string;
  sample: LoadRead;
  sessions: readonly MonitorSession[];
  readAtMs: number;
  leftAtMs: number;
}
let left: LeftReading | null = null;
let forgetting: CancelDelay | undefined;

function leave(reading: LeftReading) {
  forgetting?.();
  left = reading;
  forgetting = deadline(() => { left = null; }, HIDDEN_KEEP_MS);
}
const leftOf = (root: string) => (left !== null && left.root === repositoryRootOf(root) && Date.now() - left.leftAtMs < HIDDEN_KEEP_MS ? left : null);

export interface ShownReading extends ReturnType<typeof useLastSamples> {
  /** The reading with its sessions, once both are known; `null` before. */
  shown: { sample: LoadRead; sessions: readonly MonitorSession[] } | null;
  /** When `shown` was read, where it is from before this screen was left. */
  leftReadAtMs: number | null;
}

/** What of this computer a screen shows: nothing before there is something to name, and on a return what it showed last. */
export function useShownReading(monitor: Pick<Monitor, 'load' | 'visible' | 'nowMs' | 'root' | 'reading' | 'sessions'>): ShownReading {
  const { root, reading, load } = monitor;
  const last = useLastSamples(monitor);
  const { latest, withCores, readAtMs } = last;
  const sessions = useMemo(() => monitor.sessions.filter(({ endedAtMs }) => endedAtMs === null), [monitor.sessions]);

  // A reading asked before the sessions were known holds none of their programs.
  const isTogether = latest !== null && !reading && sessions.every(({ agent }) => agent.pid === null || agent.pid in latest.sessions);
  const [hasLanded, setLanded] = useState(false);
  if (isTogether && !hasLanded) setLanded(true);
  useTimeout(() => setLanded(true), latest !== null && !hasLanded ? { after: SESSIONS_AWAITED_MS } : null);

  const [before, setBefore] = useState(() => leftOf(root));
  useTimeout(() => setBefore(null), before ? { at: before.leftAtMs + HIDDEN_KEEP_MS } : null);

  const now = useRef<Omit<LeftReading, 'leftAtMs'> | null>(null);
  const live = useMemo(() => (latest && (hasLanded || isTogether) ? { sample: latest, sessions } : null), [latest, hasLanded, isTogether, sessions]);
  useEffect(() => {
    const whole = (latest?.mac?.cpuCores ?? null) !== null;
    now.current = live && whole && !load.namesGone && load.status !== 'off' ? { root: repositoryRootOf(root), ...live, readAtMs } : null;
  }, [live, latest, load.namesGone, load.status, root, readAtMs]);
  useEffect(() => () => {
    if (now.current) leave({ ...now.current, leftAtMs: Date.now() });
  }, []);

  const isLeft = live === null && before !== null && load.status !== 'off';
  return { ...last, withCores, shown: live ?? (isLeft ? before : null), leftReadAtMs: isLeft ? before.readAtMs : null };
}
