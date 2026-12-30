import { useEffect, useMemo, useState } from 'react';

import type { TaskAsk } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { useTaskAsks } from '@/widgets/work-monitor';

import type { ForYouSessionRow } from './for-you-row';
import { tasksByFolder } from './started-tasks';

const holds = (folder: string, path: string) => path === folder || path.startsWith(`${folder}/`);
const decides = ({ what }: TaskAsk): ForYouSessionRow['state'] => (what.kind === 'choice' || what.kind === 'plan' ? 'answer' : 'approval');

/** One row for each task of the open folder's project whose agent asks, with its first question's age. O(asks × tasks). */
export function waitingTaskRowsOf(asks: readonly TaskAsk[], tasks: readonly StartedTask[], rootPath: string, nowMs: number): ForYouSessionRow[] {
  const named = tasksByFolder(tasks);
  return tasks.flatMap((task): ForYouSessionRow[] => {
    const ask = asks.find((asked) => asked.task === task.id);
    if (!ask || !(holds(task.repository, rootPath) || holds(task.folder, rootPath))) return [];
    return [{ kind: 'session', worktreeId: task.id, worktree: folderName(task.folder), task: { id: task.id, name: named.get(task.folder)?.name ?? task.branch }, branch: task.branch, path: task.folder, state: decides(ask), firstSeenMs: ask.askedAt === null ? nowMs : Date.parse(ask.askedAt) }];
  });
}

/** The session list's rows, each as old as the question Atlas heard there, and the waiting tasks the list does not have. O(listed × waiting). */
export function withWaitingTasks(listed: readonly ForYouSessionRow[], waiting: readonly ForYouSessionRow[]): readonly ForYouSessionRow[] {
  if (waiting.length === 0) return listed;
  const aged = listed.map((row) => {
    const heard = waiting.find(({ path }) => path === row.path);
    return heard && heard.firstSeenMs < row.firstSeenMs ? { ...row, firstSeenMs: heard.firstSeenMs } : row;
  });
  return [...aged, ...waiting.filter(({ path }) => !listed.some((row) => row.path === path))];
}

const NONE: readonly ForYouSessionRow[] = [];

/** Who waits as Atlas heard it from the agents it started: known without the session list, and while no page is open. */
export function useWaitingTaskRows(rootPath: string | null): readonly ForYouSessionRow[] {
  const asks = useTaskAsks(rootPath !== null);
  const asking = [...new Set(asks.map(({ task }) => task))].sort().join('\n');
  const [known, setKnown] = useState<{ atMs: number; tasks: readonly StartedTask[] } | null>(null);
  useEffect(() => {
    if (asking === '') return undefined;
    let isCurrent = true;
    startedWorkLink.list()
      .then((list) => (list.is === 'done' ? list.value : []))
      .catch((): StartedTask[] => [])
      .then((tasks) => { if (isCurrent) setKnown({ atMs: Date.now(), tasks }); });
    return () => { isCurrent = false; };
  }, [asking]);
  return useMemo(() => (rootPath === null || known === null || asks.length === 0 ? NONE : waitingTaskRowsOf(asks, known.tasks, rootPath, known.atMs)), [asks, known, rootPath]);
}
