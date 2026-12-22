import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import type { Monitor, MonitorSession } from '../../model/monitor-view';

/** One request as it is said. */
export interface SpokenRequest {
  key: string;
  name: string;
  /** `null`: not read. */
  about: string | null;
}

export interface Speech {
  /** The open requests already said: each session's, with when it was asked. */
  said: ReadonlyMap<string, number | null>;
  /** A load read failed and none has answered since. */
  loadFailed: boolean;
  /** What the live region holds now: it changes only when there is something new to say. */
  now: { kind: 'waits'; requests: readonly SpokenRequest[] } | { kind: 'loadFailed' | 'loadBack' } | null;
}

export const SILENT: Speech = { said: new Map(), loadFailed: false, now: null };

const requestOf = ({ key, name, agent }: MonitorSession): SpokenRequest => ({ key, name, about: askedAbout(agent.ask) });

const isSame = (a: SpokenRequest, b: SpokenRequest) => a.key === b.key && a.name === b.name && a.about === b.about;

/** Whether what the region holds is still so; words of a request that is over, or no longer read, leave it. */
const stillSo = (now: Speech['now'], waits: readonly MonitorSession[], loadFailed: boolean) =>
  now?.kind === 'waits' ? now.requests.every(held => waits.some(session => isSame(requestOf(session), held))) : now?.kind !== 'loadFailed' || loadFailed;

/** What to say after one more read: each request once, also when a hidden page forgot since when it stands, a load read that fails once until it is read again, and then that it is. */
export function nextSpeech(speech: Speech, waits: readonly MonitorSession[], load: Monitor['load']['status']): Speech {
  const saidSince = ({ key }: MonitorSession) => speech.said.get(key) ?? null;
  const sinceOf = (session: MonitorSession) => session.agent.ask?.sinceMs ?? saidSince(session);
  const fresh = waits.filter(session => !speech.said.has(session.key) || (saidSince(session) !== null && sinceOf(session) !== saidSince(session)));
  const loadFailed = load === 'failed' || (load === 'pending' && speech.loadFailed);
  const failedNow = loadFailed && !speech.loadFailed;
  const back = load === 'read' && speech.loadFailed;
  const still = stillSo(speech.now, waits, loadFailed) ? speech.now : null;
  const learnt = waits.some(session => sinceOf(session) !== saidSince(session));
  if (fresh.length === 0 && !learnt && still === speech.now && loadFailed === speech.loadFailed && waits.length === speech.said.size) return speech;
  return {
    said: new Map(waits.map(session => [session.key, sinceOf(session)])),
    loadFailed,
    now: fresh.length > 0 ? { kind: 'waits', requests: fresh.map(requestOf) } : failedNow ? { kind: 'loadFailed' } : back ? { kind: 'loadBack' } : still,
  };
}

/** What a request asks about, as read: the agent's question, its command or the path it names. */
export function askedAbout(ask: RunningAsk | null): string | null {
  if (ask === null) return null;
  if (ask.kind === 'outside') return ask.question ?? ask.step?.step.line.words.join(' ') ?? null;
  return ask.line?.words.join(' ') ?? ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null);
}
