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

/** `held` as it stands now, with words read since it was said; `null` once it is over, renamed or no longer read. */
function standing(held: SpokenRequest, waits: readonly MonitorSession[]): SpokenRequest | null {
  const session = waits.find(({ key }) => key === held.key);
  const now = session && requestOf(session);
  if (!now || now.name !== held.name) return null;
  if (now.about === held.about) return held;
  return held.about === null ? now : null;
}

/** What the region goes on holding: itself while nothing about it changed. */
function stillSaid(now: Speech['now'], waits: readonly MonitorSession[], loadFailed: boolean): Speech['now'] {
  if (now?.kind === 'loadFailed') return loadFailed ? now : null;
  if (now?.kind !== 'waits') return now;
  const requests = now.requests.flatMap(held => standing(held, waits) ?? []);
  if (requests.length < now.requests.length) return null;
  return requests.every((request, at) => request === now.requests[at]) ? now : { kind: 'waits', requests };
}

/** What to say after one more read: each request once, also when a hidden page forgot since when it stands, a load read that fails once until it is read again, and then that it is. */
export function nextSpeech(speech: Speech, waits: readonly MonitorSession[], load: Monitor['load']['status']): Speech {
  const saidSince = ({ key }: MonitorSession) => speech.said.get(key) ?? null;
  const sinceOf = (session: MonitorSession) => session.agent.ask?.sinceMs ?? saidSince(session);
  const fresh = waits.filter(session => !speech.said.has(session.key) || (saidSince(session) !== null && sinceOf(session) !== saidSince(session)));
  const loadFailed = load === 'failed' || (load === 'pending' && speech.loadFailed);
  const failedNow = loadFailed && !speech.loadFailed;
  const back = load === 'read' && speech.loadFailed;
  const still = stillSaid(speech.now, waits, loadFailed);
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
