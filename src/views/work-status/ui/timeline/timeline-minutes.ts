import type { LoadHistory } from '@/shared/lib/work-status/signals/load-history';

import type { MonitorSession } from '../../model/monitor-view';
import { momentsIn, recordOf, type TimeWindow, type Unread } from './timeline-series';
import { commandIn, totalOf, usesOf, type SessionStep } from './timeline-work';

const MINUTE_MS = 60_000;

export interface MinuteRow {
  /** The end of the minute. */
  atMs: number;
  /** At its highest moment in cores, both figures of that one sample; `null`: not read then, for `why`. */
  load: { cores: number; gb: number } | null;
  why: Unread['why'] | null;
  toolUses: number;
  command: SessionStep | null;
}

/** The chart's own values as one row a minute, newest first. O(moments x sessions + minutes x steps). */
export function minutesOf(
  history: LoadHistory,
  sessions: readonly MonitorSession[],
  only: MonitorSession | null,
  steps: readonly SessionStep[],
  window: TimeWindow,
): MinuteRow[] {
  const cores = recordOf(history, sessions, only, 'cpu', window);
  const coreMoments = momentsIn(cores, window);
  const gbAt = new Map(momentsIn(recordOf(history, sessions, only, 'memory', window), window).map(moment => [moment.atMs, moment.value]));
  const rows: MinuteRow[] = [];
  for (let toMs = window.toMs; toMs > window.fromMs; toMs -= MINUTE_MS) {
    const minute = { fromMs: toMs - MINUTE_MS, toMs };
    const inside = coreMoments.filter(moment => moment.atMs > minute.fromMs && moment.atMs <= toMs);
    const highest = inside.reduce<(typeof inside)[number] | null>((best, moment) => (best === null || moment.value > best.value ? moment : best), null);
    const bins = usesOf(only ? [only] : sessions, window).bins.filter(bin => bin.atMs > minute.fromMs && bin.atMs <= toMs);
    rows.push({
      atMs: toMs,
      load: highest && { cores: highest.value, gb: gbAt.get(highest.atMs) ?? 0 },
      why: highest ? null : (cores.unread.find(stretch => stretch.fromMs < toMs && stretch.toMs > minute.fromMs)?.why ?? null),
      toolUses: bins.reduce((sum, bin) => sum + totalOf(bin.counts), 0),
      command: commandIn(steps, minute),
    });
  }
  return rows;
}
