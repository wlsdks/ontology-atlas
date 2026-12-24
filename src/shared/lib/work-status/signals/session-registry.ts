import type { LastLeft, RunningAgent } from './running-board';
import { compareText } from '../../locale-text/text-order';
import { folderName } from '../work-tracks';

/**
 * The number, colour and key each session keeps on every tab of Monitor. A session takes the lowest
 * free number when it is first seen and holds it until 15 minutes after it ended, so nobody is ever
 * renumbered or recoloured. The key is a counter of its own: it says nothing about the session.
 */

/** Sessions with a colour of their own; a higher number is neutral. */
const COLOURED_SESSIONS = 5;
export const NUMBER_KEPT_MS = 15 * 60_000;

export interface RegisteredSession {
  key: string;
  number: number;
  hue: 1 | 2 | 3 | 4 | 5 | null;
  /** As last read; of a session that left, with no step, question or task. */
  agent: RunningAgent;
  name: string;
  endedAtMs: number | null;
}

export interface SessionRegistry {
  /** The next key's counter: it only rises, so a key is never given twice in an app run. */
  readonly next: number;
  /** By number. */
  readonly sessions: readonly RegisteredSession[];
}

export const EMPTY_SESSION_REGISTRY: SessionRegistry = { next: 1, sessions: [] };

/** The same counter with nobody in it, for another repository. */
export const forgetSessions = (registry: SessionRegistry): SessionRegistry => ({ next: registry.next, sessions: [] });

/** What is kept of an agent no longer read: which one it was, and no step, question or task of it. */
const withoutWords = (agent: RunningAgent, line: RunningAgent['line']): RunningAgent => ({
  ...agent,
  line,
  ask: null,
  liftedBy: null,
  allSubagents: [],
  background: [],
  recent: [],
});

/** The session with no step, question or task: its number, colour, name, places and times. */
export const withoutSteps = (session: RegisteredSession): RegisteredSession => ({ ...session, agent: withoutWords(session.agent, { kind: 'noStep', sinceMs: null }) });

/** The session called by its branch or folder. */
export const withoutName = (session: RegisteredSession): RegisteredSession => {
  // An Atlas conversation is called by its program, which every read says again.
  if (session.agent.name === null || session.agent.tool === 'atlas') return session;
  const agent = { ...session.agent, name: null };
  return { ...session, agent, name: nameOf(agent) };
};

/** The registry with no session's name in it; itself when it holds none. */
export function withoutSessionNames(registry: SessionRegistry): SessionRegistry {
  const sessions = registry.sessions.map(withoutName);
  return sessions.every((session, at) => session === registry.sessions[at]) ? registry : { ...registry, sessions };
}

/** What outlives the page: each session's number, colour, key and times. */
export const numbersOnly = (registry: SessionRegistry): SessionRegistry => ({
  next: registry.next,
  sessions: registry.sessions.map(session => withoutName(withoutSteps(session))),
});

const nameOf = (agent: RunningAgent): string => agent.name ?? agent.branch ?? (agent.folder ? folderName(agent.folder) : agent.key);

const endOf = (agent: RunningAgent): number | null => (agent.line.kind === 'ended' ? agent.line.endedAtMs : null);

/** Whether `agent` is the session held: the same key, and not a later program that took its pid. */
function isSame(held: RegisteredSession, agent: Pick<RunningAgent, 'key' | 'startedAtMs'>): boolean {
  if (held.agent.key !== agent.key) return false;
  const before = held.agent.startedAtMs;
  return before === null || agent.startedAtMs === null || before === agent.startedAtMs;
}

/** When the session held was last seen at work, also when it left while no page looked. */
function lastHereOf(held: RegisteredSession, left: ReadonlyMap<string, LastLeft>): number | null {
  const { key } = held.agent;
  const last = left.get(key);
  return last && isSame(held, { key, startedAtMs: last.startedAtMs }) ? last.agent.lastHereMs : null;
}

const NOBODY_LEFT: ReadonlyMap<string, LastLeft> = new Map();

const byStart = (a: RunningAgent, b: RunningAgent) =>
  (a.startedAtMs ?? Number.POSITIVE_INFINITY) - (b.startedAtMs ?? Number.POSITIVE_INFINITY) || compareText(a.key, b.key);

function lowestFree(taken: ReadonlySet<number>): number {
  let number = 1;
  while (taken.has(number)) number += 1;
  return number;
}

/**
 * The registry after one read. `registry` itself when nothing changed. A session still drawn keeps
 * its number however long ago it ended. One that `left` tells of ended when it was last at work, any
 * other now. O(sessions x agents), both a few dozen at most.
 */
export function registerSessions(registry: SessionRegistry, agents: readonly RunningAgent[], nowMs: number, left: ReadonlyMap<string, LastLeft> = NOBODY_LEFT): SessionRegistry {
  const waiting = new Set(agents);
  const kept: RegisteredSession[] = [];
  for (const held of registry.sessions) {
    const agent = agents.find(candidate => isSame(held, candidate));
    if (agent) {
      waiting.delete(agent);
      const endedAtMs = endOf(agent);
      kept.push(agent === held.agent && endedAtMs === held.endedAtMs ? held : { ...held, agent, name: nameOf(agent), endedAtMs });
      continue;
    }
    const endedAtMs = held.endedAtMs ?? lastHereOf(held, left) ?? nowMs;
    if (nowMs - endedAtMs >= NUMBER_KEPT_MS) continue;
    kept.push(endedAtMs === held.endedAtMs ? held : { ...held, agent: withoutWords(held.agent, { kind: 'ended', endedAtMs, files: null, sinceMs: null }), endedAtMs });
  }
  if (waiting.size === 0 && kept.length === registry.sessions.length && kept.every((session, at) => session === registry.sessions[at])) return registry;

  const taken = new Set(kept.map(session => session.number));
  let { next } = registry;
  for (const agent of [...waiting].sort(byStart)) {
    const number = lowestFree(taken);
    taken.add(number);
    kept.push({ key: `k${next}`, number, hue: number <= COLOURED_SESSIONS ? (number as 1 | 2 | 3 | 4 | 5) : null, agent, name: nameOf(agent), endedAtMs: endOf(agent) });
    next += 1;
  }
  return { next, sessions: kept.sort((a, b) => a.number - b.number) };
}
