import { useCallback, useSyncExternalStore } from 'react';

import {
  gitDatesSince,
  type GitDatedRow,
  type GitPathLastChange,
} from '@/shared/lib/git/tauri-git';

type PathDates = ReadonlyMap<string, GitPathLastChange>;

/** One folder's dates under one history. A map keeps its identity while no fact in it changed. */
export interface GitDates {
  /** The history the rows were read under; `null` when they may not be kept for the next ask. */
  history: string | null;
  /** By vault-relative path. */
  documents: PathDates;
  /** By repository-relative path. */
  code: PathDates;
  /** The version of each cited file on disk; `null` when only its text can tell. */
  stamps: ReadonlyMap<string, string | null>;
}

const NO_DATES: GitDates = { history: null, documents: new Map(), code: new Map(), stamps: new Map() };

interface PendingAsk {
  documents: Set<string>;
  code: Set<string>;
  answer: Promise<GitDates | null>;
}

interface FolderDates {
  kept: GitDates;
  /** The last ask sent to Git, settled or not; the next one starts after it. */
  last: Promise<unknown>;
  /** Asked but not started: every ask made meanwhile joins it, so no answer is older than its ask. */
  next: PendingAsk | null;
  /** The history of the last answer, or why there was none. `undefined` before the first. */
  outcome: string | undefined;
  /** How often that outcome changed. */
  moves: number;
}

/** Folders whose dates are held, the last few asked. */
const MAX_FOLDERS = 4;
/** Paths held for one folder, as the native side bounds its own; past it the next ask starts over. */
const MAX_PATHS = 100_000;
/** How often history may move under one ask, as in a rebase, before the last answer stands. */
const MAX_ATTEMPTS = 4;
/** Catches a commit made elsewhere while this window keeps the focus, as the folder's own check does. */
const HISTORY_CHECK_MS = 60_000;

const folders = new Map<string, FolderDates>();
const moveListeners = new Set<() => void>();

function folderOf(root: string): FolderDates {
  const folder = folders.get(root) ?? { kept: NO_DATES, last: Promise.resolve(), next: null, outcome: undefined, moves: 0 };
  // Most recently asked last.
  folders.delete(root);
  folders.set(root, folder);
  for (const [oldest, { next }] of folders) {
    if (folders.size <= MAX_FOLDERS) break;
    if (!next) folders.delete(oldest);
  }
  return folder;
}

/**
 * The folder's commit dates as of now or later: Git walks history only for paths not dated yet, and
 * for all of them when history moved. Asks made before one starts are answered by it; asks made
 * while one runs share one more after it. `null` when history kept moving: what is shown then stands; rejects when the
 * folder is in no repository.
 */
export function askGitDates(root: string, documents: Iterable<string>, code: Iterable<string>): Promise<GitDates | null> {
  const folder = folderOf(root);
  const ask = folder.next ?? startAfterLast(root, folder);
  for (const path of documents) ask.documents.add(path);
  for (const path of code) ask.code.add(path);
  return ask.answer;
}

function startAfterLast(root: string, folder: FolderDates): PendingAsk {
  const ask: PendingAsk = {
    documents: new Set(),
    code: new Set(),
    answer: folder.last.then(() => {
      folder.next = null;
      return readDates(root, folder, ask);
    }),
  };
  folder.next = ask;
  folder.last = ask.answer.catch(() => null);
  return ask;
}

async function readDates(root: string, folder: FolderDates, ask: PendingAsk): Promise<GitDates | null> {
  try {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const held = folder.kept.history === null || folder.kept.documents.size + folder.kept.code.size > MAX_PATHS ? NO_DATES : folder.kept;
      const reply = await gitDatesSince(root, {
        history: held.history,
        vaultPaths: [...ask.documents].filter((path) => !held.documents.has(path)),
        repoPaths: [...ask.code].filter((path) => !held.code.has(path)),
        seenRepoPaths: [...ask.code].flatMap((path) =>
          held.code.has(path) ? [{ path, stamp: held.stamps.get(path) ?? null }] : [],
        ),
      });
      if (!reply) return null;
      if (reply.reset) {
        folder.kept = NO_DATES;
        continue;
      }
      folder.kept = withRows(held, reply.history, reply.rows);
      noteOutcome(folder, reply.history ?? 'not kept');
      return folder.kept;
    }
    // Any later answer is another outcome, so the history check asks these screens to try again.
    noteOutcome(folder, 'still moving');
    return null;
  } catch (error) {
    noteOutcome(folder, 'unreadable');
    throw error;
  }
}

function noteOutcome(folder: FolderDates, outcome: string): void {
  const moved = folder.outcome !== undefined && folder.outcome !== outcome;
  folder.outcome = outcome;
  if (moved) announceMove(folder);
}

function announceMove(folder: FolderDates): void {
  folder.moves += 1;
  for (const listener of moveListeners) listener();
}

function withRows(held: GitDates, history: string | null, rows: readonly GitDatedRow[]): GitDates {
  const stamps = new Map(held.stamps);
  const documents: GitPathLastChange[] = [];
  const code: GitPathLastChange[] = [];
  for (const { document, stamp, ...change } of rows) {
    (document ? documents : code).push(change);
    if (!document) stamps.set(change.path, stamp);
  }
  const next = { history, documents: withChanges(held.documents, documents), code: withChanges(held.code, code), stamps };
  const isHeld =
    history === held.history &&
    next.documents === held.documents &&
    next.code === held.code &&
    rows.every(({ document, path, stamp }) => document || held.stamps.get(path) === stamp);
  return isHeld ? held : next;
}

function withChanges(held: PathDates, changes: readonly GitPathLastChange[]): PathDates {
  const changed = changes.filter((change) => !sameChange(held.get(change.path), change));
  return changed.length === 0 ? held : new Map([...held, ...changed.map((change) => [change.path, change] as const)]);
}

/** Whether both maps say the same of the same paths, as after a commit that touched none of them. */
export function sameDates(a: PathDates, b: PathDates): boolean {
  return a === b || (a.size === b.size && [...b.values()].every((change) => sameChange(a.get(change.path), change)));
}

function sameChange(held: GitPathLastChange | undefined, change: GitPathLastChange): boolean {
  return (
    held !== undefined &&
    held.exists === change.exists &&
    held.isDir === change.isDir &&
    held.lastChangedAt === change.lastChangedAt &&
    (held.lastCommit ?? null) === (change.lastCommit ?? null)
  );
}

/** Screens that show dates of `root`, and what ends the check they share. */
const checks = new Map<string, { screens: number; stop: () => void }>();

/**
 * Compares the history and the cited files on disk with what is held, at three short Git runs and no
 * walk. A cited file lies outside the vault, so the folder watcher never reports it.
 */
async function checkAgain(root: string): Promise<void> {
  const held = folders.get(root)?.kept ?? NO_DATES;
  const now = await askGitDates(root, [], held.code.keys()).catch(() => null);
  const folder = folders.get(root);
  // Another history has announced itself (`noteOutcome`).
  if (folder && now && now !== held && now.history !== null && now.history === held.history) announceMove(folder);
}

function startHistoryCheck(root: string): () => void {
  const check = () => {
    if (document.visibilityState === 'visible') void checkAgain(root);
  };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  const timer = window.setInterval(check, HISTORY_CHECK_MS);
  return () => {
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', check);
    window.clearInterval(timer);
  };
}

function watchHistory(root: string, listener: () => void): () => void {
  moveListeners.add(listener);
  const check = checks.get(root) ?? { screens: 0, stop: startHistoryCheck(root) };
  checks.set(root, check);
  check.screens += 1;
  return () => {
    moveListeners.delete(listener);
    check.screens -= 1;
    if (check.screens > 0) return;
    check.stop();
    checks.delete(root);
  };
}

const noFolder = () => () => {};

/**
 * A number that changes when the folder's history moved or a cited file was written since the dates
 * were last read: a commit, a checkout, a rebase, an edit in another program. A screen that shows dates asks for them again then.
 */
export function useGitHistoryMoves(root: string | null): number {
  const subscribe = useCallback((listener: () => void) => (root ? watchHistory(root, listener) : noFolder()), [root]);
  return useSyncExternalStore(
    subscribe,
    () => (root ? (folders.get(root)?.moves ?? 0) : 0),
    () => 0,
  );
}

/** Test seam: forget every folder between cases. */
export function resetKeptGitDates(): void {
  folders.clear();
}
