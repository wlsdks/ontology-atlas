import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';
import type { MonitorSession, PortLine } from '@/widgets/work-monitor';

import type { CommitMade } from './commits';
import { hasFailedIn } from './lanes';
import { withoutThoseShown, type EndedServer } from './ports';
import type { High, TimeWindow } from './record';
import { doesOf, isCommand, type SessionStep } from './steps';

/** What the area tells of the last minutes while no session is open. */

const ENDED_AT_MOST = 15;
const MINUTE_MS = 60_000;

/** Still so. */
export type Going = { key: string; session: MonitorSession; sinceMs: number } & ({ is: 'waits' } | { is: 'runs'; step: SessionStep['step']; kind: StepKind });

type ServerNamed = Pick<PortLine, 'ports' | 'folder' | 'script' | 'name'>;

/** Over, at `atMs`. */
export type Happened = { key: string; atMs: number } & (
  | { is: 'ended'; session: MonitorSession; step: SessionStep['step'] }
  | { is: 'changed'; session: MonitorSession; file: string; more: number }
  | { is: 'commit'; session: MonitorSession | null; subject: string }
  | { is: 'quiet'; session: MonitorSession }
  | { is: 'server'; line: ServerNamed }
  /** Not seen listening after `fromMs`; at `atMs` it was gone. */
  | { is: 'serverEnded'; line: ServerNamed; fromMs: number }
  /** `kind`: what its holder ran at that moment. */
  | { is: 'high'; high: High; kind: StepKind | null }
);

const keyOf = ({ session, subagent, step }: SessionStep) => `${session.key}:${subagent ?? 0}:${step.seq}`;

/** Who waits first, the longest first, then what runs. O(steps). */
export function goingOn(sessions: readonly MonitorSession[], steps: readonly SessionStep[]): Going[] {
  const bySince = (a: Going, b: Going) => a.sinceMs - b.sinceMs;
  const waits = sessions.flatMap((session): Going[] => {
    const { ask, group } = session.agent;
    return session.endedAtMs === null && group === 'needsYou' && ask !== null ? [{ is: 'waits', key: `waits:${session.key}`, session, sinceMs: ask.sinceMs ?? 0 }] : [];
  });
  const runs = steps.flatMap((each): Going[] => {
    const { session, step } = each;
    const { kind } = step.line;
    return kind !== null && step.endedAtMs === null && session.endedAtMs === null && isCommand(each) ? [{ is: 'runs', key: keyOf(each), session, sinceMs: step.startedAtMs, step, kind }] : [];
  });
  return [...waits.sort(bySince), ...runs.sort(bySince)];
}

/** Newest first, fifteen at most. `steps` newest first. O(steps + commits + ports). */
export function happenedIn({ steps, commits, quiet, servers, endedServers, high }: {
  steps: readonly SessionStep[];
  commits: readonly CommitMade[];
  quiet: readonly { session: MonitorSession; sinceMs: number }[];
  servers: readonly PortLine[];
  endedServers: readonly EndedServer[];
  high: High | null;
}, window: TimeWindow): Happened[] {
  const isIn = (atMs: number) => atMs >= window.fromMs && atMs <= window.toMs;
  const events: Happened[] = [];
  const changes = new Map<string, { event: Extract<Happened, { is: 'changed' }>; files: Set<string> }>();
  for (const each of steps) {
    const { session, step } = each;
    const { endedAtMs, line } = step;
    if (doesOf(step.tool) === 'change' && !each.asked && !step.failed && isIn(endedAtMs ?? step.startedAtMs)) {
      const atMs = endedAtMs ?? step.startedAtMs;
      const file = line.words.join(' ');
      const key = `changed:${session.key}:${Math.floor(atMs / MINUTE_MS)}`;
      const known = changes.get(key);
      if (known) {
        known.files.add(file);
        known.event.more = known.files.size - 1;
      } else {
        const event: Extract<Happened, { is: 'changed' }> = { is: 'changed', key, atMs, session, file, more: 0 };
        changes.set(key, { event, files: new Set([file]) });
        events.push(event);
      }
    }
    if (hasFailedIn(each, window) || (line.kind !== null && isCommand(each) && endedAtMs !== null && isIn(endedAtMs))) events.push({ is: 'ended', key: keyOf(each), atMs: endedAtMs!, session, step });
  }
  for (const { hash, atMs, session, subject } of commits) events.push({ is: 'commit', key: `commit:${hash}`, atMs, session, subject });
  for (const { session, sinceMs } of quiet) if (isIn(sinceMs)) events.push({ is: 'quiet', key: `quiet:${session.key}`, atMs: sinceMs, session });
  for (const line of servers) if (line.isServer && line.startedAtMs !== null && isIn(line.startedAtMs)) events.push({ is: 'server', key: `server:${line.key}`, atMs: line.startedAtMs, line });
  for (const line of withoutThoseShown(endedServers, servers)) {
    const { key, startedAtMs, endedFromMs: fromMs, endedToMs: atMs } = line;
    if (startedAtMs !== null && isIn(startedAtMs)) events.push({ is: 'server', key: `server:${key}`, atMs: startedAtMs, line });
    if (isIn(atMs)) events.push({ is: 'serverEnded', key, atMs, line, fromMs });
  }
  if (high) {
    const { atMs } = high.moment;
    const ran = steps.find(each => each.session.key === high.holder?.key && each.step.line.kind !== null && isCommand(each) && each.step.startedAtMs <= atMs && (each.step.endedAtMs ?? Infinity) >= atMs);
    events.push({ is: 'high', key: 'high', atMs, high, kind: ran?.step.line.kind ?? null });
  }
  return events.sort((a, b) => b.atMs - a.atMs).slice(0, ENDED_AT_MOST);
}
