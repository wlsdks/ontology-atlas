import type { UndoCannotTell, UndoChangedGroup, UndoShownText } from '@/shared/lib/agent-undo';

import { changeAfter, filesOfRequest, type RequestFile } from './request-files';

export type WhyNotShown = Exclude<UndoShownText['kind'], 'text' | 'no-file'>;
const whyNotShownOf = ({ kind }: UndoShownText): WhyNotShown | null => (kind === 'text' || kind === 'no-file' ? null : kind);
/** Why the two texts of a change cannot stand side by side, without which nothing is put back. */
export const notShown = ({ before, after }: UndoCannotTell): WhyNotShown | null => whyNotShownOf(before) ?? whyNotShownOf(after);

export const canGoBack = (change: UndoCannotTell): boolean => !change.undone && change.heldBack === null && notShown(change) === null;

/** One file of which nobody can tell whether the agent changed it, however often it changed. */
export interface FileToCheck {
  path: string;
  change: RequestFile['change'];
  /** The newest first. */
  changes: readonly [UndoCannotTell, ...UndoCannotTell[]];
  undone: boolean;
  canGoBack: boolean;
}

/** One per path, the one that changed last first. O(changes log changes). */
export function filesToCheck(cannotTell: readonly UndoCannotTell[]): FileToCheck[] {
  const changesOf = new Map<string, [UndoCannotTell, ...UndoCannotTell[]]>();
  for (const change of cannotTell.toSorted((one, other) => one.turn - other.turn)) {
    const older = changesOf.get(change.path);
    changesOf.set(change.path, older ? [change, ...older] : [change]);
  }
  return [...changesOf].map(([path, changes]) => ({
    path,
    change: changes.toReversed().reduce<RequestFile['change'] | null>((before, { change }) => changeAfter(before, change), null)!,
    changes,
    undone: changes.every(({ undone }) => undone),
    canGoBack: changes.some(canGoBack),
  })).toSorted((one, other) => other.changes[0].turn - one.changes[0].turn);
}

/**
 * A file the agent wrote that also changed in a way nobody can tell stands once: where a press puts it
 * back, and where none does, with what the agent wrote.
 */
export function eachInOnePlace(groups: readonly UndoChangedGroup[], toCheck: readonly FileToCheck[]): { toCheck: readonly FileToCheck[]; isBelow: (file: RequestFile) => boolean } {
  const offered = new Set(toCheck.filter((file) => file.canGoBack).map(({ path }) => path));
  const isBelow = (file: RequestFile) => !file.undone && file.heldBack !== null && offered.has(file.path);
  const above = new Set(filesOfRequest(groups).filter((file) => !file.undone && !isBelow(file)).map(({ path }) => path));
  return { toCheck: toCheck.filter(({ path }) => !above.has(path)), isBelow };
}
