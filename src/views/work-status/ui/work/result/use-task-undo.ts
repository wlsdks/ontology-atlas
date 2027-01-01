import { useEffect, useEffectEvent } from 'react';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useAgentChanges, useTakeBack } from '@/widgets/git-repository';

import { undoOf } from '../../../model/work/task-undo';

/** What a task's agent changed and can be undone, read while it rests: an undo waits for the agent. */
export function useTaskUndo(task: Pick<StartedTask, 'id' | 'folder' | 'startedAt' | 'repository'>, isAtWork: boolean) {
  // A worktree lies beside its repository, outside what the person opened, so Atlas may be asked about the repository alone.
  const { changes } = useAgentChanges(isAtWork ? null : task.repository);
  const takeBack = useTakeBack(task.repository, lookAtGitAgain);
  const closeSaid = useEffectEvent(takeBack.closeSaid);
  useEffect(() => {
    if (isAtWork) closeSaid();
  }, [isAtWork]);
  return { takeBack, requests: changes?.requests ?? [], of: changes && undoOf(task, changes) };
}
