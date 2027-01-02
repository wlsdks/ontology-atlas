import type { UndoChangedGroup, UndoConversationChanges, UndoHeldBack } from '@/shared/lib/agent-undo';

/** What the conversation's list held when a request started. */
export interface RequestStart {
  groups: ReadonlySet<string>;
  cannotTell: ReadonlySet<string>;
  /** An earlier turn's changes were not listed yet; they join the list during this request. */
  unrecorded: boolean;
}

export const requestStartOf = (changes: UndoConversationChanges): RequestStart => ({
  groups: new Set(changes.groups.map((group) => group.id)),
  cannotTell: new Set(changes.cannotTell.map((file) => file.id)),
  unrecorded: changes.unrecorded,
});

export interface RequestChanges {
  /** The groups the latest request wrote, oldest first. */
  latest: readonly UndoChangedGroup[];
  /** The other requests, the newest first; each one's groups are oldest first. */
  earlier: readonly (readonly UndoChangedGroup[])[];
}

/**
 * Tells the latest request's groups from the ones before it. Nothing is called the latest request's
 * unless it is known to be: a conversation whose start was not seen, or a late record that may be
 * an earlier turn's, counts as earlier.
 */
export function splitRequests(groups: readonly UndoChangedGroup[], start: RequestStart | null): RequestChanges {
  const byTurn = new Map<number, UndoChangedGroup[]>();
  for (const group of groups) byTurn.set(group.turn, [...(byTurn.get(group.turn) ?? []), group]);
  const turns = [...byTurn.keys()].toSorted((one, other) => other - one);
  const addedTurns = turns.filter((turn) => start !== null && byTurn.get(turn)!.some((group) => !start.groups.has(group.id)));
  const isTold = addedTurns.length > (start?.unrecorded ? 1 : 0);
  const latestTurn = isTold ? addedTurns[0]! : null;
  return {
    latest: latestTurn === null ? [] : byTurn.get(latestTurn)!,
    earlier: turns.filter((turn) => turn !== latestTurn).map((turn) => byTurn.get(turn)!),
  };
}

/** What nobody can tell the agent made, of the latest request alone. A late record may be an earlier turn's. */
export function cannotTellOfRequest({ cannotTell }: UndoConversationChanges, start: RequestStart | null, latest: readonly UndoChangedGroup[]): UndoConversationChanges['cannotTell'] {
  if (start === null) return [];
  const added = cannotTell.filter((file) => !start.cannotTell.has(file.id));
  return start.unrecorded ? added.filter(({ turn }) => turn === latest[0]?.turn) : added;
}

type WrittenChange = UndoChangedGroup['files'][number]['change'];

export interface RequestFile {
  path: string;
  /** `madeAndRemoved`: these writes made the file and took it away again, so its removal is no loss of an older one. */
  change: WrittenChange | 'madeAndRemoved';
  /** Every write of it is back. */
  undone: boolean;
  /** Why its newest standing write cannot go back; a later write of the same request is no reason. */
  heldBack: UndoHeldBack | null;
}

export function changeAfter(before: RequestFile['change'] | null, change: WrittenChange): RequestFile['change'] {
  if (before === 'created') return change === 'deleted' ? 'madeAndRemoved' : 'created';
  if (before === 'madeAndRemoved') return change === 'deleted' ? 'madeAndRemoved' : 'created';
  // A file that stood before and was written anew is a changed one.
  if (before === 'deleted' && change === 'created') return 'modified';
  return change;
}

/** One line per file, in the order the request first wrote them. O(files of the groups). */
export function filesOfRequest(groups: readonly UndoChangedGroup[]): RequestFile[] {
  const files = new Map<string, RequestFile>();
  for (const group of groups) {
    for (const file of group.files) {
      const before = files.get(file.path);
      files.set(file.path, {
        path: file.path,
        change: changeAfter(before?.change ?? null, file.change),
        undone: group.undone && (before?.undone ?? true),
        // Groups run oldest first, so the newest standing write has the last word.
        heldBack: group.undone ? before?.heldBack ?? null : file.heldBack,
      });
    }
  }
  return [...files.values()];
}

/** How many files the groups still hold changed. */
export const standingFiles = (groups: readonly UndoChangedGroup[]): number =>
  filesOfRequest(groups).filter((file) => !file.undone).length;

/**
 * How many of them an Undo gives back: a write goes back whole or not at all, so a file held back keeps
 * those written with it. O(files of the groups).
 */
export function undoableFiles(groups: readonly UndoChangedGroup[]): number {
  const files = filesOfRequest(groups).filter((file) => !file.undone);
  const held = new Set(files.filter((file) => file.heldBack !== null).map(({ path }) => path));
  for (const group of groups) {
    if (!group.undone && group.files.some(({ path }) => held.has(path))) for (const { path } of group.files) held.add(path);
  }
  return files.filter(({ path }) => !held.has(path)).length;
}

export interface OthersChanges {
  /** Files only someone else changed while the request ran: Undo leaves them. */
  setApart: readonly string[];
  /** A write still standing took so long that someone else's save may be inside it. */
  mayBeInside: boolean;
}

export const othersIn = (groups: readonly UndoChangedGroup[], changedByOthers: UndoConversationChanges['changedByOthers']): OthersChanges => ({
  setApart: changedByOthers.filter((changed) => changed.turn === groups[0]?.turn).flatMap((changed) => changed.files)
    .filter((path) => !groups.some((group) => group.files.some((file) => file.path === path))),
  mayBeInside: groups.some((group) => !group.undone && group.mayHoldOthers),
});
