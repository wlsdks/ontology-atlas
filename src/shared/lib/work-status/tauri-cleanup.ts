import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

/** Mirrors `src-tauri/src/work_status/cleanup/`, which owns the contract. */
export type CleanupFetchState = 'fetched' | 'failed' | 'noRemote';

/** Why Rust kept an item; each kind maps to one `workStatus.cleanup.kept.*` key. */
export type CleanupKeptReason =
  | { kind: 'notInBase' }
  | { kind: 'inOther'; branch: string }
  | { kind: 'uncommitted' }
  | { kind: 'agent' }
  | { kind: 'terminal' }
  | { kind: 'program' }
  | { kind: 'liveLock' }
  | { kind: 'files'; paths: string[]; more: number }
  | { kind: 'secret'; paths: string[]; more: number }
  | { kind: 'filtered'; paths: string[]; more: number }
  | { kind: 'settings' }
  | { kind: 'originAhead' }
  | { kind: 'outside' }
  | { kind: 'changed' }
  | { kind: 'gitStopped' }
  | { kind: 'main' }
  | { kind: 'base' }
  | { kind: 'noWork' }
  | { kind: 'folderGone' }
  | { kind: 'unmatched' };

export interface CleanupItem {
  /** `branch:<name>`, `worktree:<id>`, or `listed:<n>` for a worktree that is never a candidate. */
  key: string;
  branch: string | null;
  sha: string;
  /** The worktree's folder name; `null` for a branch without one. */
  worktree: string | null;
  /** Seconds since the epoch. */
  lastCommitAt: number | null;
}

export interface CleanupKept extends CleanupItem {
  reason: CleanupKeptReason;
}

export interface CleanupPlan {
  planId: string;
  baseBranch: string;
  /** `at` is the judged fetch's time in milliseconds, when known. */
  fetch: { state: CleanupFetchState; at: number | null };
  /** Oldest last commit first: the order Rust removes them in. */
  remove: CleanupItem[];
  kept: CleanupKept[];
}

export type CleanupEvent =
  | { event: 'removing'; key: string }
  | { event: 'removed'; key: string; sha: string }
  | { event: 'gone'; key: string }
  | { event: 'kept'; key: string; reason: CleanupKeptReason }
  /** Bytes this disk gained over the run. */
  | { event: 'finished'; freed: number | null }
  | { event: 'puttingBack'; key: string }
  | { event: 'putBack'; key: string }
  | { event: 'notPutBack'; key: string; name: string }
  | { event: 'putBackFinished'; count: number };

/** The cleanup acts on the macOS app only: Windows reads no process's working folder. */
export function isCleanupAvailable(): boolean {
  return isTauri() && !(typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
}

/** The press: Rust fetches origin and answers a plan, valid for ten minutes. */
export function planCleanup(repositoryPath: string): Promise<CleanupPlan> {
  return invoke<CleanupPlan>('work_status_cleanup_plan', { repositoryPath });
}

function channelOf(onEvent: (event: CleanupEvent) => void): Channel<CleanupEvent> {
  const channel = new Channel<CleanupEvent>();
  channel.onmessage = onEvent;
  return channel;
}

/** Removes the offered plan's items; each step arrives through `onEvent`, the last as `finished`. */
export function runCleanup(planId: string, onEvent: (event: CleanupEvent) => void): Promise<void> {
  return invoke('work_status_cleanup_run', { planId, onEvent: channelOf(onEvent) });
}

/** Puts back what the run removed; the last step arrives as `putBackFinished`. */
export function putBackCleanup(runId: string, onEvent: (event: CleanupEvent) => void): Promise<void> {
  return invoke('work_status_cleanup_put_back', { runId, onEvent: channelOf(onEvent) });
}

/** The dialog closed: Put back ends. */
export function closeCleanup(runId: string): Promise<void> {
  return invoke('work_status_cleanup_close', { runId });
}
