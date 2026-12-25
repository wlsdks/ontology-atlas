import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

import type { WorkaroundsActs, WorkaroundsOperations } from '@/shared/contract/workarounds';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { inTurn } from '@/shared/lib/git/repository/turn-wait';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the map joins the others whole
  interface Acts extends WorkaroundsActs {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the map joins the others whole
  interface Operations extends WorkaroundsOperations {}
}

/**
 * The installed app's workarounds lens (`src-tauri/crates/workarounds/src/commands.rs`, types in
 * `src-tauri/crates/workaround-count/src/lib.rs`): every type mirrors a Rust payload field for
 * field, and both sides read `src-tauri/crates/workaround-count/tests/fixtures/contract.json`.
 * The web has no lens: each call rejects with `workarounds-bridge-unavailable` there.
 */

/** A counted shape: a row of `workaround-count/shapes.json` and `topology.workarounds.shape.<id>`. */
export type WorkaroundShape =
  | 'focusLater'
  | 'stateLater'
  | 'waitLayout'
  | 'waitStore'
  | 'retryFrames'
  | 'swallowed'
  | 'emptyCatch'
  | 'lintOff';

/** A concept the map draws, or a repository-relative folder no concept covers. */
export type PlaceId = `concept:${string}` | `folder:${string}`;

/** One workaround: a line in a file. */
export interface WorkaroundFinding {
  shape: WorkaroundShape;
  /** Repository-relative, `/`-separated. */
  file: string;
  /** 1-based. */
  line: number;
  /** The line, trimmed, at most 160 characters. */
  text: string;
  /** The rule a `lintOff` line turns off. */
  rule?: string;
}

export interface WorkaroundPlace {
  id: PlaceId;
  /** Null for a folder no concept covers. */
  conceptId: string | null;
  folder: string;
  count: number;
  /** Null when the history does not reach eight weeks back. */
  countEightWeeksAgo: number | null;
  /** 1-5 for the five places with most workarounds. */
  rank: 1 | 2 | 3 | 4 | 5 | null;
  /**
   * Most first; `example` is the shape's first line, `rule` the one every `lintOff` line turns off. `fixBranch` is the branch a fix of the shape
   * here starts on, named by Rust's fix start rule before any `-2` a taken name adds.
   */
  shapes: { shape: WorkaroundShape; count: number; rule?: string; example: WorkaroundFinding; fixBranch: string }[];
  /** Most first. */
  files: { file: string; count: number }[];
}

/** One week of the strip: the count at the week's last first-parent commit. */
export interface WorkaroundWeek {
  /** Monday, `YYYY-MM-DD`, local time. */
  weekStart: string;
  commit: string;
  total: number;
  /** Places with a count above zero that week. */
  byPlace: Record<PlaceId, number>;
}

export interface WorkaroundReport {
  status: 'ready' | 'noRepository' | 'noLanguage';
  total: number;
  filesCounted: number;
  /** Files left out because they could not be read. */
  unreadable: number;
  offMapTotal: number;
  /** Every place with a workaround, most first, then by id. */
  places: WorkaroundPlace[];
  /** Oldest first, at most 12. */
  weeks: WorkaroundWeek[];
  /** The first commit's date when the history is shorter than 12 weeks. */
  historyStart: string | null;
  /** The checked-out commit; empty when there is no repository. */
  head: string;
}

/** The working tree's count first, then one week at a time (`index` 1-12). */
export type WorkaroundProgress =
  | { kind: 'now'; report: WorkaroundReport }
  | { kind: 'week'; index: number; week: WorkaroundWeek };

export interface FixStarted {
  /** The branch name. */
  fixId: string;
  branch: string;
  /** Absolute path. */
  worktree: string;
  baseCommit: string;
  /** The fixing conversation's first message. */
  brief: string;
}

/** `starting`: this Atlas is writing its files. `merged`: the branch is an ancestor of HEAD, or every workaround it removed is gone from the checkout. */
export interface FixRecord {
  fixId: string;
  branch: string;
  worktree: string;
  placeId: PlaceId;
  shape: WorkaroundShape;
  state: 'starting' | 'open' | 'merged' | 'worktreeGone' | 'startStopped';
  /** Null unless judged in this run of the app. */
  verdict: FixVerdict | null;
}

/**
 * The checking conversation's ground: the fix's checks copied into a detached worktree of its base
 * commit. With no `checkFiles` nothing runs and the fix is judged with a null line.
 */
export interface CheckPrepared {
  fixId: string;
  baseWorktree: string;
  worktree: string;
  /** Repository-relative test files the fix added or changed. */
  checkFiles: string[];
  /** The checking conversation's first message. */
  brief: string;
  /** Paths the fix changed that configure an agent or a tool, left out of its commit. */
  leftOut: string[];
}

export type FixVerdict =
  | { kind: 'fixed'; before: number; after: number; removed: WorkaroundFinding[]; check: string }
  | { kind: 'nothingRemoved' }
  | { kind: 'noCheck' }
  | { kind: 'checkPassesOld'; check: string }
  | { kind: 'checkFailsNew'; check: string }
  | { kind: 'newWorkaround'; count: number; first: WorkaroundFinding }
  | { kind: 'notRun'; reason: 'restarted' | 'noReport' | 'failedToRun' | 'busy' | 'notCommitted' | 'notCommittedFiltered' | 'notCommittedNoIdentity' }
  | { kind: 'worktreeGone' };

/** Rejections carry the Rust code (`already-running`, `nothing-to-fix`, `no-repository`, `git-identity-missing`, `worktree-failed`, `worktree-gone`). */
async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw codedFailure('workarounds-bridge-unavailable');
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const { code, detail, raw } = parseNativeError(error);
    throw codedFailure(code ?? 'workarounds-failed', (code ? detail : raw) || null);
  }
}

/** Counts the repository that holds the vault; the working tree and each week arrive on `onProgress`. */
export function readWorkarounds(
  vaultRoot: string,
  onProgress: (progress: WorkaroundProgress) => void,
): Promise<WorkaroundReport> {
  if (!isTauri()) return Promise.reject(codedFailure('workarounds-bridge-unavailable'));
  return call('workarounds_read', { vaultRoot, onProgress: new Channel<WorkaroundProgress>(onProgress) });
}

export function startWorkaroundFix(vaultRoot: string, placeId: PlaceId, shape: WorkaroundShape): Promise<FixStarted> {
  return inTurn(vaultRoot, 'fix', () => call('workarounds_fix_start', { vaultRoot, placeId, shape }));
}

export function listWorkaroundFixes(vaultRoot: string): Promise<FixRecord[]> {
  return call('workarounds_fix_list', { vaultRoot });
}

export function prepareWorkaroundFixCheck(fixId: string): Promise<CheckPrepared> {
  return call('workarounds_fix_check_prepare', { fixId });
}

/** `checkLine` is the checking conversation's `ATLAS-CHECK-RESULT` line, null when it gave none. */
export function judgeWorkaroundFix(fixId: string, checkLine: string | null): Promise<FixVerdict> {
  return call('workarounds_fix_judge', { fixId, checkLine });
}

/** The first message of a conversation that writes concepts for `folder`. */
export function workaroundMapFolderBrief(vaultRoot: string, folder: string): Promise<string> {
  return call('workarounds_map_folder_brief', { vaultRoot, folder });
}
