import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import type { FieldLight } from '@/shared/lib/work-status/tauri-work-status-field';

import type { MonitorSession } from '../../../model/monitor-view';

/** What one session, or nobody in particular, has to do with a lit dot. */
export interface MarkPart {
  /** `null`: not committed in a worktree that no session, or more than one, works in. */
  session: MonitorSession | null;
  /** The file, and the worktree it is not committed in; `null` for one only read. */
  path: string;
  worktreeId: string | null;
  uncommitted: boolean;
  /** The newest act; `null` when Git gave no time. */
  atMs: number | null;
  /** When the session last opened it with a step, to read or to change; `null` for a file only found uncommitted. */
  openedAtMs: number | null;
  readAtMs: number | null;
  /** When the uncommitted file was last written. */
  changedAtMs: number | null;
}

/** One lit dot. */
export interface Mark {
  dot: number;
  /** Newest act first: the first one colours the dot. */
  parts: readonly MarkPart[];
  /** Not committed in two worktrees or more. */
  twice: boolean;
}

const newest = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
const byAct = (a: MarkPart, b: MarkPart) => (b.atMs ?? -Infinity) - (a.atMs ?? -Infinity) || Number(b.uncommitted) - Number(a.uncommitted);

/** The one session of each worktree: those still at work before those that ended, `null` when two share it. */
export function ownersOf(sessions: readonly MonitorSession[]): ReadonlyMap<string, MonitorSession | null> {
  const owners = new Map<string, MonitorSession | null>();
  for (const group of [sessions.filter(session => session.endedAtMs === null), sessions.filter(session => session.endedAtMs !== null)]) {
    const found = new Map<string, MonitorSession | null>();
    for (const session of group) {
      const id = session.agent.worktreeId;
      if (id !== null && !owners.has(id)) found.set(id, found.has(id) ? null : session);
    }
    for (const [id, owner] of found) owners.set(id, owner);
  }
  return owners;
}

/** Whether `a` and `b` light the same dots in the same colours: a board read makes new sessions of the same facts. */
export function lightAlike(a: readonly MonitorSession[], b: readonly MonitorSession[]): boolean {
  const factsOf = ({ key, number, hue, name, endedAtMs, agent }: MonitorSession) => [key, number, hue, name, endedAtMs !== null, agent.key, agent.worktreeId].join();
  return a.length === b.length && a.every((session, index) => factsOf(session) === factsOf(b[index]!));
}

function sessionsByPid(sessions: readonly MonitorSession[]): ReadonlyMap<number, MonitorSession> {
  const byPid = new Map<number, MonitorSession>();
  for (const session of sessions) {
    // By key, which an ended session keeps while its program is gone.
    const pid = pidOfAgentKey(session.agent.key);
    if (pid !== null && (session.endedAtMs === null || !byPid.has(pid))) byPid.set(pid, session);
  }
  return byPid;
}

/** One light's parts, one a session: its steps and its worktree's uncommitted file as one act. */
function partsOf(light: FieldLight, owners: ReadonlyMap<string, MonitorSession | null>, byPid: ReadonlyMap<number, MonitorSession>, withSteps: boolean): MarkPart[] {
  const parts = new Map<string, MarkPart>();
  for (const hand of withSteps ? light.hands : []) {
    const session = byPid.get(hand.pid);
    if (!session) continue;
    const held = parts.get(session.key);
    const openedAtMs = newest(held?.openedAtMs ?? null, newest(hand.readAtMs, hand.changedAtMs));
    parts.set(session.key, { session, path: light.path, worktreeId: null, uncommitted: false, atMs: openedAtMs, openedAtMs, readAtMs: newest(held?.readAtMs ?? null, hand.readAtMs), changedAtMs: null });
  }
  for (const { worktreeId, changedAtMs } of light.uncommitted) {
    const session = owners.get(worktreeId) ?? null;
    const key = session?.key ?? `worktree:${worktreeId}`;
    const held = parts.get(key);
    parts.set(key, { session, path: light.path, worktreeId, uncommitted: true, atMs: newest(held?.atMs ?? null, changedAtMs), openedAtMs: held?.openedAtMs ?? null, readAtMs: held?.readAtMs ?? null, changedAtMs });
  }
  return [...parts.values()];
}

/**
 * The lit dots, oldest act first so the newest is drawn last. A step of a program no session row
 * stands for lights nothing; without steps only uncommitted files are lit. O(lights log lights).
 */
export function marksOf(lights: Iterable<FieldLight>, sessions: readonly MonitorSession[], withSteps: boolean): Mark[] {
  const owners = ownersOf(sessions);
  const byPid = sessionsByPid(sessions);
  const marks = new Map<number, { parts: MarkPart[]; twice: boolean }>();
  for (const light of lights) {
    const parts = partsOf(light, owners, byPid, withSteps);
    if (parts.length === 0) continue;
    const held = marks.get(light.dot);
    marks.set(light.dot, { parts: [...(held?.parts ?? []), ...parts], twice: (held?.twice ?? false) || light.uncommitted.length > 1 });
  }
  return [...marks]
    .map(([dot, { parts, twice }]) => ({ dot, parts: parts.toSorted(byAct), twice }))
    .sort((a, b) => (a.parts[0]!.atMs ?? -Infinity) - (b.parts[0]!.atMs ?? -Infinity));
}

/** How many lit files were only read, and how many are not committed: many files may share a dot. O(marks). */
export function litFiles(marks: readonly Mark[]): { read: number; changed: number } {
  const parts = marks.flatMap(mark => mark.parts);
  const changed = new Set(parts.filter(part => part.uncommitted).map(part => part.path));
  return { read: new Set(parts.map(part => part.path)).size - changed.size, changed: changed.size };
}

/** The marks of one session alone; a ring says nothing about one session, so none is kept. */
export function onlyOf(marks: readonly Mark[], key: string | null): readonly Mark[] {
  if (key === null) return marks;
  return marks.flatMap(mark => {
    const parts = mark.parts.filter(part => part.session?.key === key);
    return parts.length > 0 ? [{ dot: mark.dot, parts, twice: false }] : [];
  });
}
