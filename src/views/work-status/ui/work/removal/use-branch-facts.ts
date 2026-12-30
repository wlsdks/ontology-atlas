import { useEffect, useState } from 'react';

import type { TaskBranchFactsOutput } from '@/shared/contract/task-folders';
import { call } from '@/shared/lib/atlas-client/call';

/** Whether the branch of `task` may go, and what goes with it: `null` until that is read, `'untold'` where Git did not say. */
export function useBranchFacts(task: string): TaskBranchFactsOutput | 'untold' | null {
  const [read, setRead] = useState<{ task: string; facts: TaskBranchFactsOutput | 'untold' } | null>(null);
  useEffect(() => {
    let isLeft = false;
    void call('task_branch_facts', { task }).then((answer) => {
      if (!isLeft) setRead({ task, facts: answer.kind === 'ok' ? answer.value : 'untold' });
    });
    return () => void (isLeft = true);
  }, [task]);
  return read?.task === task ? read.facts : null;
}
