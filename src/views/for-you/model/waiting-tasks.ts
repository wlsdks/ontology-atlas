import { useEffect, useMemo, useState } from 'react';

import type { TaskAsk } from '@/shared/contract/task-asks';
import type { RepositoryWaits, WaitingAgentsNow } from '@/shared/contract/waiting-agents';
import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { useTaskAsks } from '@/widgets/work-monitor';

import type { ForYouSessionRow } from './for-you-row';
import { tasksByFolder } from './started-tasks';

const holds = (folder: string, path: string) => path === folder || path.startsWith(`${folder}/`);
const decides = ({ what }: TaskAsk): ForYouSessionRow['state'] => (what.kind === 'choice' || what.kind === 'plan' ? 'answer' : 'approval');

const firstLineIn = (text: string): string => text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

function askedLine({ what }: TaskAsk): string {
  switch (what.kind) {
    case 'command': return spelledOut(firstLineIn(what.command));
    case 'edit': case 'write': return spelledOut(what.file);
    case 'tool': return spelledOut(what.name);
    case 'plan': return spelledOut(firstLineIn(what.plan.replace(/^#+\s*/gm, '')));
    case 'choice': return spelledOut(firstLineIn(what.questions[0]?.text ?? ''));
  }
}

/** One row for each task whose agent asks, with its first question and that one's age; a project outside these folders is named. O(asks × tasks). */
export function waitingTaskRowsOf(asks: readonly TaskAsk[], tasks: readonly StartedTask[], folders: readonly string[], nowMs: number): ForYouSessionRow[] {
  const named = tasksByFolder(tasks);
  return tasks.flatMap((task): ForYouSessionRow[] => {
    const ask = asks.find((asked) => asked.task === task.id);
    if (!ask) return [];
    const isOfHere = folders.some((folder) => holds(task.repository, folder) || holds(task.folder, folder));
    return [{ kind: 'session', worktreeId: task.id, worktree: folderName(task.folder), task: { id: task.id, name: named.get(task.folder)?.name ?? task.branch }, branch: task.branch, path: task.folder, state: decides(ask), ...(!isOfHere && { project: folderName(task.repository) }), asks: askedLine(ask), firstSeenMs: ask.askedAt === null ? nowMs : Date.parse(ask.askedAt) }];
  });
}

/** The session list's rows, each with the question Atlas heard there and its age, and the waiting tasks the list does not have. O(listed × waiting). */
export function withWaitingTasks(listed: readonly ForYouSessionRow[], waiting: readonly ForYouSessionRow[]): readonly ForYouSessionRow[] {
  if (waiting.length === 0) return listed;
  const aged = listed.map((row) => {
    const heard = waiting.find(({ path }) => path === row.path);
    return heard ? { ...row, asks: heard.asks, firstSeenMs: Math.min(heard.firstSeenMs, row.firstSeenMs) } : row;
  });
  return [...aged, ...waiting.filter(({ path }) => !listed.some((row) => row.path === path))];
}

/** How many agents wait where no page lists them: each task once, though the menu bar knows its session too. O(repositories × folders). */
export function closedPageWaits({ repositories }: WaitingAgentsNow, agentsFolder: string | null, waiting: readonly ForYouSessionRow[]): number {
  const depth = ({ folders }: RepositoryWaits) => Math.max(0, ...folders.filter((folder) => agentsFolder !== null && holds(folder, agentsFolder)).map(({ length }) => length));
  const here = repositories.reduce<RepositoryWaits | null>((deepest, one) => (depth(one) > (deepest ? depth(deepest) : 0) ? one : deepest), null);
  const tasks = new Set([...waiting.map(({ worktreeId }) => worktreeId), ...(here?.tasks ?? [])]);
  return tasks.size + (here?.sessions ?? 0);
}

const NONE: readonly ForYouSessionRow[] = [];

/** Who waits as Atlas heard it from the agents it started: known without the session list, and while no page is open. */
export function useWaitingTaskRows(openFolder: string | null, codeFolder: string | null): readonly ForYouSessionRow[] {
  const isAsked = openFolder !== null || codeFolder !== null;
  const asks = useTaskAsks(isAsked);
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
  return useMemo(() => {
    if (!isAsked || known === null || asks.length === 0) return NONE;
    return waitingTaskRowsOf(asks, known.tasks, [openFolder, codeFolder].filter((folder) => folder !== null), known.atMs);
  }, [asks, codeFolder, isAsked, known, openFolder]);
}
