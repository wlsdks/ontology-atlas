import { useEffect, useState } from 'react';

import type { TaskBranchFactsOutput } from '@/shared/contract/task-folders';
import { call } from '@/shared/lib/atlas-client/call';

export type BranchFacts = { is: 'reads' } | { is: 'read'; facts: TaskBranchFactsOutput } | { is: 'failed'; failure: unknown };

/** Whether the branch of `task` may go, and which commits go. Asked again with each new `of`. */
export function useBranchFacts(task: string, of: string): BranchFacts {
  const [read, setRead] = useState<{ task: string; of: string; facts: BranchFacts } | null>(null);
  useEffect(() => {
    let isLeft = false;
    void call('task_branch_facts', { task }).then((answer) => {
      if (!isLeft) setRead({ task, of, facts: answer.kind === 'ok' ? { is: 'read', facts: answer.value } : { is: 'failed', failure: answer.failure } });
    });
    return () => void (isLeft = true);
  }, [task, of]);
  return read?.task === task && read.of === of ? read.facts : { is: 'reads' };
}
