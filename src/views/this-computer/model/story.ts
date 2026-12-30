import type { LoadHistory } from '@/shared/lib/work-status/signals/load-history';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { PortRow } from '@/shared/lib/work-status/tauri-work-status';
import { portLinesOf, type Monitor, type MonitorSession } from '@/widgets/work-monitor';

import type { Unit } from './chart-choice';
import { commitsMade } from './commits';
import { sessionsAlone } from './glance';
import { goingOn, happenedIn, type Going, type Happened } from './happened';
import { laneOf, type Lane } from './lanes';
import { highOf, momentsIn, recordOf, type High, type LoadRecord, type Moment, type TimeWindow } from './record';
import { stepsOf } from './steps';

const USE_STEP_MS = 20_000;

/** Everything the chart, the lanes and the feed show of one stretch of time. */
export interface Story {
  window: TimeWindow;
  /** In the order of each moment's parts. */
  sessions: readonly MonitorSession[];
  record: LoadRecord;
  moments: readonly Moment[];
  high: High | null;
  lanes: ReadonlyMap<string, Lane>;
  going: readonly Going[];
  happened: readonly Happened[];
}

export interface Told extends Pick<Monitor, 'sessions' | 'activity'> {
  hands: HeldHands;
  history: LoadHistory;
  ports: readonly PortRow[] | null;
}

/** Made once a reading: what it takes goes with the steps held and with moments times sessions. */
export function storyOf({ sessions, activity, hands, history, ports }: Told, unit: Unit, window: TimeWindow): Story {
  const steps = stepsOf(sessions, hands);
  const commits = commitsMade({ sessions, activity }, window);
  const alone = sessionsAlone(sessions);
  const record = recordOf(history, sessions, unit, window);
  const moments = momentsIn(record, window);
  const high = highOf(moments, sessions, unit);
  const quiet = alone.flatMap(({ session, quietSinceMs }) => (quietSinceMs !== null && session.endedAtMs === null ? [{ session, sinceMs: quietSinceMs }] : []));
  return {
    window, sessions, record, moments, high,
    lanes: new Map(alone.map(({ session, quietSinceMs }) => [
      session.key,
      laneOf(session, quietSinceMs !== null, steps.filter((each) => each.session.key === session.key), commits.filter((made) => made.session?.key === session.key), window),
    ])),
    going: goingOn(sessions, steps),
    happened: happenedIn({ steps, commits, quiet, servers: portLinesOf(ports ?? [], sessions), high }, window),
  };
}

/** The tool uses of the 20 s that hold `atMs`. */
export const usesAt = (sessions: readonly MonitorSession[], atMs: number): number =>
  sessions.reduce((sum, { toolUsesPer20s }) => sum + (toolUsesPer20s.find((bin) => atMs >= bin.atMs && atMs < bin.atMs + USE_STEP_MS)?.count ?? 0), 0);
