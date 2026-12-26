import { runQuietTalk, runQuietTurn } from '@/features/acp-session';
import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { firstJobRequest, jobCasesRequest, jobLinked, jobRenamed, keepJobAnswer, readJobAnswer, taughtJob, taughtJobs } from '@/shared/lib/organization/taught-jobs';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { nativeOrganizationUndoHandWrite } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { folders } from './folder-follower';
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
  renamed: jobRenamed,
  linked: jobLinked,
  turn: (...asked) => (IS_CLAUDE_IN_TERMINAL ? runQuietTalk : runQuietTurn)(...asked),
  now: () => Date.now(),
};

/** The work on the jobs of the folder at `rootPath`, made at the first ask. */
export function teachFolderAt(rootPath: string): TeachFolder {
  const known = folders.get(rootPath);
  if (known) return known;
  const made = new TeachFolder(rootPath, CALLS);
  folders.set(rootPath, made);
  return made;
}
