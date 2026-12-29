import { useEffect, useState } from 'react';

import type { TaskFolderFactsOutput } from '@/shared/contract/task-folders';
import { call } from '@/shared/lib/atlas-client/call';

export type FolderFacts = { is: 'reads' } | { is: 'read'; facts: TaskFolderFactsOutput } | { is: 'failed'; failure: unknown };

/** What clearing the folder of `task` away would hold and take. Asked again with each new `of`; what was read stands until the next answer. */
export function useFolderFacts(task: string, of: string | null): FolderFacts {
  const [read, setRead] = useState<{ of: string; facts: FolderFacts } | null>(null);
  useEffect(() => {
    if (of === null) return;
    let isLeft = false;
    void call('task_folder_facts', { task }).then((answer) => {
      if (!isLeft) setRead({ of, facts: answer.kind === 'ok' ? { is: 'read', facts: answer.value } : { is: 'failed', failure: answer.failure } });
    });
    return () => void (isLeft = true);
  }, [task, of]);
  return read !== null && read.of === of ? read.facts : { is: 'reads' };
}
