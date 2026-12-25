import { getTauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * The nightly map check's commands (`src-tauri/crates/automations/src/map_check.rs`): fixed rules over the
 * concepts, their files and Git, run in the installed app. No agent, no AI, no network, and Rust
 * writes no file; the caller keeps the result.
 */

export type MapCheckRule = 'codeChanged' | 'citedFileGone' | 'namesGoneFile' | 'descriptionBehind';

export interface MapCheckFinding {
  /** The concept's slug. */
  conceptId: string;
  rule: MapCheckRule;
  /** The file the finding is about; `''` for `descriptionBehind`. */
  path: string;
  /** ISO time of the change; `null` when Git does not say. */
  date: string | null;
  /** Only for `descriptionBehind`. */
  daysBehind: number | null;
}

export type MapCheckOutcome = 'checked' | 'noGit' | 'overTime' | 'stopped';

/** Any outcome but `checked` carries no findings. */
export interface MapCheckResult {
  outcome: MapCheckOutcome;
  /** `null` on a detached HEAD or outside Git. */
  branch: string | null;
  /** `compared + notDated`. */
  concepts: number;
  compared: number;
  notDated: number;
  /** The slugs of the concepts not compared, sorted: at most 5,000; `notDated` is the true number. */
  leftOut: string[];
  /** Whether any concept cites code. */
  hasCode: boolean;
  /** A folder was too deep, refused or past a limit, so the counts are not of the whole folder. */
  partlyListed: boolean;
  /** At most 5,000; `totalFindings` is the true number. */
  findings: MapCheckFinding[];
  totalFindings: number;
  wallMs: number;
  cpuMs: number;
}

/**
 * Checks the granted folder at `rootPath`. `runId` is the caller's name for this run, the one
 * `stopMapCheck` takes. Rejects with `map-check-folder-unreadable` or `map-check-git-failed`.
 */
export async function runMapCheck(rootPath: string, runId: string): Promise<MapCheckResult> {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('no-app-runtime');
  return invoke<MapCheckResult>('run_map_check', { rootPath, runId });
}

/** Ends the run named `runId` and its Git; that run then answers `stopped`. */
export async function stopMapCheck(runId: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke<null>('stop_map_check', { runId });
}

/**
 * Memory pressure normal, both load averages under half the cores, and Atlas open for 2 minutes. An
 * `overdue` check, due for 24 hours, no longer waits for the load.
 */
export async function mapCheckMayStart({ overdue }: { overdue: boolean }): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return invoke<boolean>('map_check_may_start', { overdue });
}
