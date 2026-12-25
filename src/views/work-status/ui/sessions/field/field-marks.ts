import type { FieldLight } from '@/shared/lib/work-status/tauri-work-status-field';

import type { MonitorSession } from '../../../model/monitor-view';

/** What one session, or nobody in particular, has to do with a lit dot. */
export interface MarkPart {
  /** `null`: not committed in a worktree that no session, or more than one, works in. */
  session: MonitorSession | null;
  path: string;
  /** The worktree it is not committed in. */
  worktreeId: string;
  /** When it was last written; `null` when Git gave no time. */
  atMs: number | null;
}

/** One lit dot. */
export interface Mark {
  dot: number;
  /** Newest act first: the first one colours the dot. */
  parts: readonly MarkPart[];
  /** Not committed in two worktrees or more. */
  twice: boolean;
}

const byAct = (a: MarkPart, b: MarkPart) => (b.atMs ?? -Infinity) - (a.atMs ?? -Infinity);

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

/** The lit dots, oldest change first so the newest is drawn last. O(lights log lights). */
export function marksOf(lights: Iterable<FieldLight>, sessions: readonly MonitorSession[]): Mark[] {
  const owners = ownersOf(sessions);
  const marks = new Map<number, { parts: MarkPart[]; twice: boolean }>();
  for (const { dot, path, uncommitted } of lights) {
    if (uncommitted.length === 0) continue;
    const parts = uncommitted.map(({ worktreeId, changedAtMs }) => ({ session: owners.get(worktreeId) ?? null, path, worktreeId, atMs: changedAtMs }));
    const held = marks.get(dot);
    marks.set(dot, { parts: [...(held?.parts ?? []), ...parts], twice: (held?.twice ?? false) || uncommitted.length > 1 });
  }
  return [...marks]
    .map(([dot, { parts, twice }]) => ({ dot, parts: parts.toSorted(byAct), twice }))
    .sort((a, b) => (a.parts[0]!.atMs ?? -Infinity) - (b.parts[0]!.atMs ?? -Infinity));
}

/** How many files are lit: many may share a dot. O(marks). */
export const litFiles = (marks: readonly Mark[]): number => new Set(marks.flatMap(mark => mark.parts.map(part => part.path))).size;

/** The marks of one session alone; a ring says nothing about one session, so none is kept. */
export function onlyOf(marks: readonly Mark[], key: string | null): readonly Mark[] {
  if (key === null) return marks;
  return marks.flatMap(mark => {
    const parts = mark.parts.filter(part => part.session?.key === key);
    return parts.length > 0 ? [{ dot: mark.dot, parts, twice: false }] : [];
  });
}
