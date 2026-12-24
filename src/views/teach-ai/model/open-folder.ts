import { useEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { runQuietTurn } from '@/features/acp-session';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { firstJobRequest, jobCasesRequest, keepJobAnswer, readJobAnswer, taughtJob, taughtJobs } from '@/shared/lib/organization/taught-jobs';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { nativeOrganizationUndoHandWrite } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { TeachFolder, type TeachCalls } from './teach-folder';

const CALLS: TeachCalls = {
  jobs: taughtJobs,
  job: taughtJob,
  first: firstJobRequest,
  cases: jobCasesRequest,
  read: readJobAnswer,
  // Marked as the app's own, or the folder's change notices announce the file as changed outside.
  keep: (rootPath, answer, day) => withinAppWriteWindow(rootPath, () => keepJobAnswer(rootPath, answer, day ?? todayStamp())),
  undo: (rootPath, receipt) => withinAppWriteWindow(rootPath, () => nativeOrganizationUndoHandWrite(rootPath, receipt)),
  turn: runQuietTurn,
  now: () => Date.now(),
};

let current: TeachFolder | null = null;

/** Leaves the work of any folder but the one at `rootPath`, and stops its runs. */
function follow(rootPath: string | null): void {
  if (current === null || current.rootPath === rootPath) return;
  current.end();
  current = null;
}

/** The work on the jobs of the open folder, made at the first ask. */
export function teachFolderAt(rootPath: string): TeachFolder {
  follow(rootPath);
  current ??= new TeachFolder(rootPath, CALLS);
  return current;
}

/** Mounted once in the shell: a run goes on without its page, and ends when another folder opens. */
export function TeachFolderFollower() {
  const { handle } = useLocalVaultState('handle');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  useEffect(() => follow(rootPath), [rootPath]);
  return null;
}
