import { useEffect, useSyncExternalStore } from 'react';

import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { groupedBy } from '@/shared/lib/grouped-by';
import { readWorkStatus, readWorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { agentTerminalOf, hasEnded, type Monitor } from '@/widgets/work-monitor';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { createLeftReader, type LeftQuestion } from '../../../model/work/left-reader';
import { asOfChanges, leftAt, treeOf, type LeftOfTask } from '../../../model/work/left-to-do';

const NOTHING: LeftOfTask = { trees: [], base: '' };

/** Of each task whose worktree was read whole. One status and one activity read a task, one after another. */
async function readLeft({ repository, tasks }: LeftQuestion): Promise<ReadonlyMap<string, LeftOfTask>> {
  const found = new Map<string, LeftOfTask>();
  const status = await readWorkStatus(repository);
  if (status.kind !== 'ok' || status.value === null) return found;
  const { baseBranch, worktrees } = status.value;
  for (const { id, folder, hasAgent } of tasks) {
    const worktree = worktrees.find(({ path, missing }) => path === folder && !missing);
    // An agent that is not the task's own may be writing there.
    if (!worktree || worktree.agentProcesses.length > (hasAgent ? 1 : 0)) {
      found.set(id, NOTHING);
      continue;
    }
    const read = await readWorktreeActivity(repository, worktree.id, baseBranch);
    if (read.kind !== 'ok' || !read.value?.whole) continue;
    const tree = treeOf(worktree, read.value);
    // Its id is one of its own repository, where the open one has another worktree of that name.
    found.set(id, tree ? { trees: [{ ...tree, id: `${repository} ${tree.id}` }], base: baseBranch ?? '' } : NOTHING);
  }
  return found;
}

export interface TasksToRead {
  tasks: readonly StartedTask[];
  open: StartedTask | null;
  /** Another answer about the open task's changes has its project asked again. */
  changes: TaskChangesRead | null;
  standings: Readonly<Record<string, AgentStanding>>;
  /** Of each task whose agent runs in another app, by the task's id: what that agent does. */
  elsewhere: ReadonlyMap<string, string>;
  /** When the sessions were last listed: the project of the open task is asked again with them, as a program started there since is no task's. */
  listedAtMs: number | null;
}

/** This page's one reader: leaving Work and coming back finds the last answer. */
const reader = createLeftReader(readLeft);

/** A turn of its agent that ended may have left something, and so may an agent that went. */
const signOf = ({ id, terminals }: StartedTask, { standings, elsewhere }: Pick<TasksToRead, 'standings' | 'elsewhere'>) =>
  `${id} ${elsewhere.get(id) ?? ''} ${terminals.map((terminal) => `${terminal.isRunning} ${standings[terminal.id]?.turnEndedAt ?? ''}`).join(' ')}`;

/** One question a project, of its tasks that Monitor does not tell, the project of the open task first. */
function questionsOf({ tasks, open, changes, standings, elsewhere, listedAtMs }: TasksToRead, isHere: (task: StartedTask) => boolean): LeftQuestion[] {
  const byProject = groupedBy(tasks.filter((task) => task.phase.is === 'ready' && !isHere(task)), ({ repository }) => repository);
  return [...byProject].map(([repository, own]) => ({
    repository,
    tasks: own.map((task) => ({ id: task.id, folder: task.folder, hasAgent: elsewhere.has(task.id) || (agentTerminalOf(task) !== null && !hasEnded(task)) })),
    signs: [own.map((task) => signOf(task, { standings, elsewhere })).join('\n'), repository === open?.repository && changes?.kind === 'read' ? changes : null, repository === open?.repository ? listedAtMs : null],
  })).sort((a, b) => Number(b.repository === open?.repository) - Number(a.repository === open?.repository));
}

/**
 * What each task left in its worktree. Monitor tells it for the worktrees of the open project it read, which are those
 * shown or worked in; every other one is read here as Work opens or the window comes back, and as an agent of it comes
 * to rest.
 */
export function useLeftOfTasks(read: TasksToRead, monitor: Pick<Monitor, 'worktrees' | 'activity' | 'baseBranch' | 'visible' | 'reading' | 'readNext'>, changesOf: (task: StartedTask) => TaskChangesRead | null): (task: StartedTask) => LeftOfTask {
  const state = useSyncExternalStore(reader.subscribe, reader.read, reader.read);
  const isHere = ({ folder }: StartedTask) => monitor.worktrees.some(({ id, path }) => path === folder && monitor.activity.has(id));
  const asks = monitor.visible && !monitor.reading;
  useEffect(() => {
    if (asks) reader.want(questionsOf(read, isHere));
  });
  useEffect(() => {
    if (!asks) return undefined;
    return () => reader.stop();
  }, [asks]);
  const leftOf = (task: StartedTask): LeftOfTask => {
    const { trees, base } = isHere(task) ? { trees: leftAt(task.folder, monitor), base: monitor.baseBranch ?? '' } : (state.get(task.id) ?? NOTHING);
    return { trees: trees.map((tree) => asOfChanges(tree, changesOf(task))), base };
  };
  const { open, changes } = read;
  const isChecking = open !== null && isHere(open) && leftOf(open).trees.some(({ left }) => left.is === 'checking');
  const worktree = isChecking ? monitor.worktrees.find(({ path }) => path === open.folder)?.id : undefined;
  const changesAtMs = changes?.kind === 'read' ? changes.askedAtMs : null;
  const { readNext } = monitor;
  // Once for each answer about its changes, so a Git that does not answer is not asked over and over.
  useEffect(() => {
    if (worktree !== undefined) readNext(worktree);
  }, [worktree, changesAtMs, readNext]);
  return leftOf;
}
