import type { LoadHistory } from '@/shared/lib/work-status/signals/load-history';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { PortRow } from '@/shared/lib/work-status/tauri-work-status';
import { portLinesOf, type CheckRecord, type Monitor, type MonitorSession } from '@/widgets/work-monitor';

import type { Unit } from './chart-choice';
import { commitsMade } from './commits';
import { sessionsAlone } from './glance';
import { goingOn, happenedIn, type Happened, type OnNow } from './happened';
import { laneOf, type Lane } from './lanes';
import type { EndedServer } from './ports';
import { highOf, momentsIn, recordOf, type High, type LoadRecord, type Moment, type TimeWindow } from './record';
import { deedsOf, type Deed } from './session-feed';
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
  going: readonly OnNow[];
  happened: readonly Happened[];
}

export interface Told extends Pick<Monitor, 'sessions' | 'activity'> {
  hands: HeldHands;
  checks: CheckRecord;
  history: LoadHistory;
  ports: readonly PortRow[] | null;
  endedServers: readonly EndedServer[];
}

/** Made once a reading: what it takes goes with the steps held and with moments times sessions. */
export function storyOf({ sessions, activity, hands, checks, history, ports, endedServers }: Told, unit: Unit, window: TimeWindow): Story {
  const steps = stepsOf(sessions, hands, checks);
  const commits = commitsMade({ sessions, activity }, window);
  const alone = sessionsAlone(sessions);
  const record = recordOf(history, sessions, unit, window);
  const moments = momentsIn(record, window);
  const high = highOf(moments, sessions, unit);
  const quiet = alone.flatMap(({ session, quietSinceMs }) => (quietSinceMs !== null && session.endedAtMs === null ? [{ session, sinceMs: quietSinceMs }] : []));
  return {
    window, sessions, record, moments, high,
    lanes: new Map(sessions.map((session) => [
      session.key,
      laneOf(session, steps.filter((each) => each.session.key === session.key), commits.filter((made) => made.session?.key === session.key), window),
    ])),
    going: goingOn(sessions, steps),
    happened: happenedIn({ steps, commits, quiet, servers: portLinesOf(ports ?? [], sessions), endedServers, high }, window),
  };
}

/** The last things each of `sessions` did, at most `most`; none for one of which nothing is held. What it asks is no deed. */
export function lastDeedsOf({ sessions, activity, hands, checks }: Pick<Told, 'sessions' | 'activity' | 'hands' | 'checks'>, window: TimeWindow, most: number): ReadonlyMap<string, readonly Deed[]> {
  const commits = commitsMade({ sessions, activity }, window);
  return new Map(sessions.map((session) => [session.key, deedsOf(stepsOf([session], hands, checks).filter(({ asked }) => !asked), most, commits.filter((made) => made.session?.key === session.key))] as const).filter(([, deeds]) => deeds.length > 0));
}

/** The tool uses of the 20 s that hold `atMs`. */
export const usesAt = (sessions: readonly MonitorSession[], atMs: number): number =>
  sessions.reduce((sum, { toolUsesPer20s }) => sum + (toolUsesPer20s.find((bin) => atMs >= bin.atMs && atMs < bin.atMs + USE_STEP_MS)?.count ?? 0), 0);
