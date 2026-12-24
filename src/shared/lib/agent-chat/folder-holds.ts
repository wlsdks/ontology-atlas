/**
 * Which conversation's turn a folder waits for (record 96e77b50): the coding agents' panels and the
 * built-in agent each tell theirs here, so that neither writes in a folder while the other does.
 */
export interface FolderHold {
  key: string;
  folder: string;
  /** The turn stands on a card, so only the person moves it on. */
  waiting: boolean;
  stop: (() => void) | null;
  /** A coding agent's turn that the next coding agent's conversation ends instead of waiting for. */
  yields: boolean;
}

const told = new Map<string, readonly FolderHold[]>();
let all: readonly FolderHold[] = [];
const listeners = new Set<() => void>();

const isSame = (one: FolderHold, other: FolderHold) => one.key === other.key && one.folder === other.folder
  && one.waiting === other.waiting && one.stop === other.stop && one.yields === other.yields;

const find = (fits: (hold: FolderHold) => boolean) => all.find(fits) ?? null;

/** Another conversation's turn that holds the folder: a coding agent's conversation starts nothing until it ends. */
export function folderHolder(key: string, folder: string | null): FolderHold | null {
  return find((hold) => hold.folder === folder && hold.key !== key && !hold.yields);
}

/** Any other conversation's turn that may write there. The built-in agent ends none, so it waits for each. */
export function folderWriter(key: string, folder: string | null): FolderHold | null {
  return find((hold) => hold.folder === folder && hold.key !== key);
}

export const folderHolds = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  read: () => all,
  /** All that `teller` holds now. A hold that did not change stays the same object, and nobody is told. */
  tell(teller: string, holds: readonly FolderHold[]): void {
    const before = told.get(teller) ?? [];
    const next = holds.map((hold) => before.find((known) => isSame(known, hold)) ?? hold);
    if (next.length === before.length && next.every((hold, at) => hold === before[at])) return;
    if (next.length === 0) told.delete(teller);
    else told.set(teller, next);
    all = [...told.values()].flat();
    for (const listener of listeners) listener();
  },
};
