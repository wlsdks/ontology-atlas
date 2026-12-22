import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import type { Monitor, MonitorSession } from '../../model/monitor-view';

export interface Speech {
  /** The open requests already said. */
  said: ReadonlySet<string>;
  /** A load read failed and none has answered since. */
  loadFailed: boolean;
  /** What the live region holds now: it changes only when there is something new to say. */
  now: { kind: 'waits'; sessions: readonly MonitorSession[] } | { kind: 'loadFailed' | 'loadBack' } | null;
}

export const SILENT: Speech = { said: new Set(), loadFailed: false, now: null };

const requestKey = ({ key, agent }: MonitorSession) => `${key}@${agent.ask?.sinceMs ?? 'unknown'}`;

/** What to say after one more read: each request once, a load read that fails once until it is read again, and then that it is. */
export function nextSpeech(speech: Speech, waits: readonly MonitorSession[], load: Monitor['load']['status']): Speech {
  const fresh = waits.filter(session => !speech.said.has(requestKey(session)));
  const loadFailed = load === 'failed' || (load === 'pending' && speech.loadFailed);
  const failedNow = loadFailed && !speech.loadFailed;
  const back = load === 'read' && speech.loadFailed;
  if (fresh.length === 0 && loadFailed === speech.loadFailed && waits.length === speech.said.size) return speech;
  const still = speech.now?.kind === 'loadFailed' && !loadFailed ? null : speech.now;
  return {
    said: new Set(waits.map(requestKey)),
    loadFailed,
    now: fresh.length > 0 ? { kind: 'waits', sessions: fresh } : failedNow ? { kind: 'loadFailed' } : back ? { kind: 'loadBack' } : still,
  };
}

/** What a request asks about, as read: the agent's question, its command or the path it names. */
export function askedAbout(ask: RunningAsk | null): string | null {
  if (ask === null) return null;
  if (ask.kind === 'outside') return ask.question ?? ask.step?.step.line.words.join(' ') ?? null;
  return ask.line?.words.join(' ') ?? ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null);
}
