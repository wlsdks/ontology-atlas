import type { OpenProject, Opened } from '@/shared/contract/projects-folder';

/** What changed around the open projects while nobody looked. */
export type ProjectNews =
  /** Found at another place, and open from there. */
  | { kind: 'moved'; projects: readonly OpenProject[] }
  /** Not there at the last choice. */
  | { kind: 'new'; projects: readonly OpenProject[] }
  /** Not at its place, nor found at another. */
  | { kind: 'lost'; projects: readonly [OpenProject] };

/** The moved ones the person was told of, by the place each stands at now. */
let read: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export const readMoves = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  read: () => read,
  add(projects: readonly OpenProject[]) {
    read = new Set([...read, ...projects.map(({ path }) => path)]);
    for (const listener of [...listeners]) listener();
  },
  /** For a test, which has no other way to a page that was just loaded. */
  forget() {
    read = new Set();
  },
};

/**
 * One at a time. What a press settles comes first: a lost one may stay for as long as its disk is away, and must hide nothing.
 * None is called lost while Atlas still looks for where it went.
 */
export function newsOf({ projects, moved, new: added, isLooking }: Opened, readMoved: ReadonlySet<string>): ProjectNews | null {
  const unread = moved.filter(({ path }) => !readMoved.has(path));
  if (unread.length > 0) return { kind: 'moved', projects: unread };
  if (added.length > 0) return { kind: 'new', projects: added };
  const lost = isLooking ? undefined : projects.find(({ isGone }) => isGone);
  return lost ? { kind: 'lost', projects: [lost] } : null;
}
