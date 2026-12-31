import { useEffect, useState } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { readWorkStatus, readWorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { agentTerminalOf, hasEnded, type Monitor } from '@/widgets/work-monitor';

import { leftAt, treeOf, type LeftTree } from '../../../model/work/left-to-do';

export interface LeftOfTask {
  trees: readonly LeftTree[];
  base: string;
}

const NOTHING: LeftOfTask = { trees: [], base: '' };
/** Another read ran, or Git was late for a part: how long until it is asked once more. */
const AGAIN_MS = 3_000;
const MOST_TRIES = 5;

/** `null` where it was not read whole. */
async function readLeft({ repository, folder }: Pick<StartedTask, 'repository' | 'folder'>, isAgentHere: boolean): Promise<LeftOfTask | null> {
  const status = await readWorkStatus(repository);
  if (status.kind !== 'ok' || status.value === null) return null;
  const { baseBranch, worktrees } = status.value;
  const worktree = worktrees.find(({ path, missing }) => path === folder && !missing);
  // An agent that is not the task's own may be writing there.
  if (!worktree || worktree.agentProcesses.length > (isAgentHere ? 1 : 0)) return NOTHING;
  const read = await readWorktreeActivity(repository, worktree.id, baseBranch);
  if (read.kind !== 'ok' || !read.value?.whole) return null;
  const tree = treeOf(worktree, read.value);
  // Its id is one of its own repository, where the open one has another worktree of that name.
  return tree && { trees: [{ ...tree, id: `${repository} ${tree.id}` }], base: baseBranch ?? '' };
}

/**
 * What the open task left in its worktree. Monitor tells it for the open project; for a task of another
 * one its repository is read here, each time `changes` is another answer: as the task opens, its agent
 * comes to rest or the window comes back.
 */
export function useLeftOfTask(task: StartedTask | null, changes: unknown, monitor: Pick<Monitor, 'worktrees' | 'activity' | 'baseBranch' | 'visible' | 'reading'>): LeftOfTask {
  const isHere = task !== null && monitor.worktrees.some(({ path }) => path === task.folder);
  const { repository, folder } = task ?? {};
  const isAgentHere = task !== null && agentTerminalOf(task) !== null && !hasEnded(task);
  const asks = !isHere && monitor.visible && !monitor.reading && changes !== null;
  const [found, setFound] = useState<LeftOfTask & { folder?: string }>(NOTHING);
  useEffect(() => {
    if (!asks || repository === undefined || folder === undefined) return undefined;
    let isLeft = false;
    let cancel: CancelDelay | null = null;
    const ask = async (triesLeft: number) => {
      const left = await readLeft({ repository, folder }, isAgentHere);
      if (isLeft) return;
      if (left) setFound({ ...left, folder });
      else if (triesLeft > 1) cancel = pollAgain(() => void ask(triesLeft - 1), AGAIN_MS);
    };
    void ask(MOST_TRIES);
    return () => {
      isLeft = true;
      cancel?.();
    };
  }, [asks, repository, folder, isAgentHere, changes]);
  if (task === null) return NOTHING;
  if (isHere) return { trees: leftAt(task.folder, monitor), base: monitor.baseBranch ?? '' };
  return found.folder === folder ? found : NOTHING;
}
