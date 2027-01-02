import { useState } from 'react';

import { standsIn } from '@/features/projects-folder';
import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { waitingSinceOf, type Monitor, type WorkRow, type WorkRows } from '@/widgets/work-monitor';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { TaskProjects } from '../../../model/work/task-projects';
import { canGoOn } from '../../../model/work/task-terminals';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import type { useLeftOfTasks } from '../left/use-left-of-tasks';
import type { RowStandings } from '../list/use-row-standings';
import type { DeskFormProps } from '../new-worktree/DeskForm';
import { useAskingTasks } from '../new-worktree/use-asking-tasks';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import type { Opening } from '../open/use-opening';
import { isAtRest } from '../row-line';
import { PlaceMeeting } from '../start-place';
import type { TaskSpell } from '../TaskState';
import { lostPlaceOf } from '../use-place-words';
import { RecentWork, type RecentTask } from './RecentWork';

export interface NewTaskPageParts {
  monitor: Monitor;
  state: DeskState;
  work: WorkRows;
  root: string;
  projects: TaskProjects | null;
  /** Why no task can start in the chosen folder. */
  unusable: string | undefined;
  onChooseFolder: () => void;
  opening: Opening;
  standings: RowStandings;
  spellOf: (row: WorkRow) => TaskSpell;
  nameOf: (row: WorkRow) => string;
  titleOf: (note: string) => string;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  leftOf: ReturnType<typeof useLeftOfTasks>;
}

/** The page a new task starts on: its form, and under it the work a person may go on with instead. */
export function useNewTaskPage({ monitor, state, work, root, projects, unusable, onChooseFolder, opening, standings: { standsOf, waits, ends }, spellOf, nameOf, titleOf, changesOf, leftOf }: NewTaskPageParts) {
  const [recentChosen, setRecentChosen] = useState<string | null>(null);
  const form: DeskFormProps = {
    repository: monitor.root,
    repositoryName: monitor.root === '' ? undefined : (projects?.nameOf(monitor.root) ?? folderName(monitor.root)),
    projects,
    unusable,
    waiting: useAskingTasks(work.rows.filter((row) => row.kind === 'task' && waitingSinceOf(row) !== null).map(({ key }) => key)),
    onChooseFolder,
    uncommittedOf: (folder) => {
      const worktree = monitor.worktrees.find(({ path }) => path === folder);
      return (worktree && monitor.activity.get(worktree.id)?.uncommitted) ?? null;
    },
    onTask: opening.openTaskById,
    onOutside: (worktree, repository) => arrivingSession.write({ worktree, repository, isOfOpenFolder: repository === monitor.root }),
  };
  // A session of the list says itself what its worktree holds.
  const listedIn = new Set([...work.elsewhere, ...work.rows.flatMap(({ session }) => (session ? [session] : []))].flatMap(({ agent }) => agent.worktreeId ?? []));
  const recentTasksOf = (at: string): RecentTask[] => work.rows.flatMap((row) => {
    if (row.kind !== 'task' || row.task.phase.is !== 'ready' || state.takenOffAtMs[row.key] !== undefined) return [];
    const { task } = row;
    if (!standsIn(task.repository, at) && !standsIn(at, task.repository)) return [];
    const read = changesOf(task);
    const end = ends.get(row.key);
    return [{
      id: row.key,
      branch: task.branch,
      name: nameOf(row),
      task,
      isAtRest: !waits(row) && !state.stopping.has(row.key) && lostPlaceOf(task) === null && isAtRest(row.session, { of: task, spell: spellOf(row), stands: standsOf(row) }),
      hasLanded: read === null ? null : read.kind === 'read' && read.landed === 'whole' && !read.uncommitted,
      isUnchanged: read?.kind === 'read' && read.files.length === 0,
      atMs: end ? Date.parse(end.came.at) : task.startedAt,
      changes: read,
      end,
      left: leftOf(task).trees[0] ?? null,
      baseBranch: leftOf(task).base || 'main',
    }];
  });
  const below = (written: WorktreeForm) => {
    const { place, box, press } = written;
    if (place === null || written.unusable !== undefined) return null;
    if (box.place && press.does === 'create' && !box.opensTerminalOnly) return <PlaceMeeting project={place} place={box.place} onOpenTask={opening.openTaskById} />;
    const isRead = standsIn(place, root) || standsIn(root, place);
    return (
      <RecentWork
        key={place}
        form={written}
        worktrees={isRead ? monitor.worktrees.filter(({ id }) => !listedIn.has(id)) : []}
        tasks={recentTasksOf(place)}
        commitsOf={(id) => (monitor.activity.get(id)?.commits ?? []).map(({ subject }) => subject)}
        titleOf={titleOf}
        onChosen={opening.countPress}
        onOpenTask={(task) => {
          opening.openTaskById(task.id);
          if (canGoOn(task)) void workDesk.continueTask(task.id);
        }}
        chosen={recentChosen}
        onChoose={setRecentChosen}
        nowMs={monitor.nowMs}
      />
    );
  };
  return { form, below };
}

export type NewTaskPage = ReturnType<typeof useNewTaskPage>;
