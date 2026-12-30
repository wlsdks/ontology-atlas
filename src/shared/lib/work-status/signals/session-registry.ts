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
  /** Its agent's while the list names it, and the last known after that. */
  toolUsesPer20s: RunningAgent['toolUsesPer20s'];
  /** Every worktree it was seen at work in. A read names one for a minute and a half after its last command there. */
  workedIn: readonly string[];
}

/** What a reload of the page keeps of a session: which program it is, and nothing it is called or works in. */
export interface ReservedNumber {
  /** `RunningAgent.key`. */
  agent: string;
  startedAtMs: number | null;
  key: string;
  number: number;
}

export interface SessionRegistry {
  /** The next key's counter: it only rises, so a key is never given twice in an app run. */
  readonly next: number;
  /** By number. */
  readonly sessions: readonly RegisteredSession[];
  /** Numbers given before a reload, each until its session is read again or `untilMs`. */
  readonly reserved?: { readonly numbers: readonly ReservedNumber[]; readonly untilMs: number };
}

export const EMPTY_SESSION_REGISTRY: SessionRegistry = { next: 1, sessions: [] };

/** The same counter with nobody in it, for another repository. Right after a reload the page may stand on none yet, so what that left stays. */
export const forgetSessions = (registry: SessionRegistry): SessionRegistry => ({ ...registry, sessions: [] });

/** What is kept of an agent no longer read: which one it was, and no step, question or task of it. */
const withoutWords = (agent: RunningAgent, line: RunningAgent['line']): RunningAgent => ({
  ...agent,
  line,
  ask: null,
  liftedBy: null,
  allSubagents: [],
  background: [],
  recent: [],
  heardFrom: [],
});

/** The session with no step, question or task: its number, colour, name, places and times. */
export const withoutSteps = (session: RegisteredSession): RegisteredSession => ({ ...session, agent: withoutWords(session.agent, { kind: 'noStep', sinceMs: null }) });

/** The session called by its branch or folder. */
export const withoutName = (session: RegisteredSession): RegisteredSession => {
  // An Atlas conversation is called by its program, which every read says again.
  if (session.agent.tool === 'atlas') return session;
  const agent = session.agent.name === null ? session.agent : { ...session.agent, name: null };
  const name = nameOf(agent);
  return agent === session.agent && name === session.name ? session : { ...session, agent, name };
};

/** The registry with no session's name in it; itself when it holds none. */
export function withoutSessionNames(registry: SessionRegistry): SessionRegistry {
  const sessions = registry.sessions.map(withoutName);
  return sessions.every((session, at) => session === registry.sessions[at]) ? registry : { ...registry, sessions };
}

/** What outlives the page: each session's number, colour, key and times. */
export const numbersOnly = (registry: SessionRegistry): SessionRegistry => ({
  ...registry,
  sessions: registry.sessions.map(session => withoutName(withoutSteps(session))),
});

/** What a reload keeps. A session that ended still holds its number, so nobody takes the colour its task shows. */
export const reservedOf = ({ next, sessions, reserved }: SessionRegistry): { next: number; numbers: ReservedNumber[] } => ({
  next,
  numbers: [
    ...sessions.map(({ key, number, agent }) => ({ agent: agent.key, startedAtMs: agent.startedAtMs, key, number })),
    ...(reserved?.numbers ?? []),
  ],
});

/** `held` itself where the agent is in no new one. */
const withPlaces = (held: readonly string[], { worktreeIds }: RunningAgent): readonly string[] => (worktreeIds.every(id => held.includes(id)) ? held : [...new Set([...held, ...worktreeIds])]);

const isReserved = (value: unknown): value is ReservedNumber => {
  if (typeof value !== 'object' || value === null) return false;
  const { agent, startedAtMs, key, number } = value as Record<string, unknown>;
  return typeof agent === 'string' && typeof key === 'string' && Number.isInteger(number) && (startedAtMs === null || typeof startedAtMs === 'number');
};

/** The registry a reloaded page starts with, from what {@link reservedOf} gave. */
export function registryAfterReload(stored: unknown, nowMs: number): SessionRegistry {
  const { next, numbers } = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>;
  if (!Number.isInteger(next) || !Array.isArray(numbers) || !numbers.every(isReserved)) return EMPTY_SESSION_REGISTRY;
  return { next: next as number, sessions: [], reserved: { numbers, untilMs: nowMs + NUMBER_KEPT_MS } };
}

const nameOf = (agent: RunningAgent): string => agent.name ?? agent.branch ?? (agent.folder ? folderName(agent.folder) : agent.key);

/** A program that runs on after the list dropped its session, as in its last second, keeps the name the list gave it. */
function nameAfter(held: RegisteredSession, agent: RunningAgent): string {
  const wasNamed = held.name !== nameOf({ ...held.agent, name: null });
  return agent.name === null && !agent.isListed && agent.tool !== 'atlas' && wasNamed ? held.name : nameOf(agent);
}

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

const hueOfNumber = (number: number): RegisteredSession['hue'] => (number <= COLOURED_SESSIONS ? (number as 1 | 2 | 3 | 4 | 5) : null);

function lowestFree(taken: ReadonlySet<number>): number {
  let number = 1;
  while (taken.has(number)) number += 1;
  return number;
}

/**
 * The registry after one read. `registry` itself when nothing changed. A session still drawn keeps
 * its number however long ago it ended. One that `left` tells of ended when it was last at work, any
 * other now. The one `openKey` names is on show, so it stays too. O(sessions x agents), both a few dozen at most.
 */
export function registerSessions(registry: SessionRegistry, agents: readonly RunningAgent[], nowMs: number, left: ReadonlyMap<string, LastLeft> = NOBODY_LEFT, openKey: string | null = null): SessionRegistry {
  const waiting = new Set(agents);
  const kept: RegisteredSession[] = [];
  for (const held of registry.sessions) {
    const agent = agents.find(candidate => isSame(held, candidate));
    if (agent) {
      waiting.delete(agent);
      const endedAtMs = endOf(agent);
      const toolUsesPer20s = agent.isListed ? agent.toolUsesPer20s : held.toolUsesPer20s;
      const isAsHeld = agent === held.agent && endedAtMs === held.endedAtMs && toolUsesPer20s === held.toolUsesPer20s;
      kept.push(isAsHeld ? held : { ...held, agent, name: nameAfter(held, agent), endedAtMs, toolUsesPer20s, workedIn: withPlaces(held.workedIn, agent) });
      continue;
    }
    const endedAtMs = held.endedAtMs ?? lastHereOf(held, left) ?? nowMs;
    if (nowMs - endedAtMs >= NUMBER_KEPT_MS && held.key !== openKey) continue;
    kept.push(endedAtMs === held.endedAtMs ? held : { ...held, agent: withoutWords(held.agent, { kind: 'ended', endedAtMs, files: null, sinceMs: null }), endedAtMs });
  }
  const isDue = registry.reserved !== undefined && (registry.reserved.numbers.length === 0 || nowMs >= registry.reserved.untilMs);
  if (waiting.size === 0 && !isDue && kept.length === registry.sessions.length && kept.every((session, at) => session === registry.sessions[at])) return registry;

  const held = isDue ? [] : (registry.reserved?.numbers ?? []);
  const free = new Set(held);
  const taken = new Set([...kept, ...held].map(({ number }) => number));
  let { next } = registry;
  for (const agent of [...waiting].sort(byStart)) {
    const before = held.find(one => free.has(one) && one.agent === agent.key && (one.startedAtMs === null || agent.startedAtMs === null || one.startedAtMs === agent.startedAtMs));
    if (before) free.delete(before);
    const number = before?.number ?? lowestFree(taken);
    taken.add(number);
    kept.push({ key: before?.key ?? `k${next}`, number, hue: hueOfNumber(number), agent, name: nameOf(agent), endedAtMs: endOf(agent), toolUsesPer20s: agent.toolUsesPer20s, workedIn: agent.worktreeIds });
    if (!before) next += 1;
  }
  const sessions = kept.sort((a, b) => a.number - b.number);
  return free.size > 0 ? { next, sessions, reserved: { numbers: [...free], untilMs: registry.reserved!.untilMs } } : { next, sessions };
}
