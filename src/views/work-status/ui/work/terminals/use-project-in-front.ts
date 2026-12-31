import { useEffect, useSyncExternalStore } from 'react';

import { standsIn } from '@/features/projects-folder';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { ListRow, Monitor, WorkRows } from '@/widgets/work-monitor';

import { boxOf, NEW_TASK } from '../../../model/work/start-boxes';
import type { TaskProjects } from '../../../model/work/task-projects';
import type { DeskState } from '../../../model/work/work-desk';
import { projectDesk, startedPrograms } from '../desk';
import type { WhatIsOpen } from '../open/use-what-is-open';
import { useStartables } from './use-startables';

export interface ProjectInFrontParts {
  monitor: Monitor;
  state: DeskState;
  work: WorkRows;
  root: string;
  projects: TaskProjects | null;
  open: WhatIsOpen;
  /** A task can start in the chosen folder. */
  isUsable: boolean;
  /** A terminal opens in it, though no task can start there. */
  opensTerminalStill: boolean;
}

/** The project whose own folder stands in the middle while nothing is chosen, its terminals, and which agents run in the tabs of any project. */
export function useProjectInFront({ monitor, state, work, root, projects, open: { elsewhere, isNothingChosen }, isUsable, opensTerminalStill }: ProjectInFrontParts) {
  const { nowMs } = monitor;
  // With no task and no session chosen a new task starts here, over the terminal of the project's own folder.
  const box = boxOf(state.boxes, NEW_TASK);
  const largeProject = useSyncExternalStore(projectDesk.subscribe, projectDesk.large);
  // The terminals of an open project open by a press on its name, also before one is in front.
  const opensTerminal = isUsable || opensTerminalStill || projects?.open.some(({ path }) => path === largeProject) === true;
  const meant = projects ? (box.project ?? projects.meant) : null;
  const project = largeProject ?? (meant === null || standsIn(meant, root) ? root : meant);
  const isLarge = isNothingChosen && opensTerminal && largeProject !== null;
  const isStartShown = isNothingChosen && !isLarge;
  const tabs = useSyncExternalStore(projectDesk.subscribe, () => projectDesk.of(project));
  const startables = useStartables(isNothingChosen ? project : root);
  useEffect(() => {
    if (isUsable && !isNothingChosen) void projectDesk.look(root);
  }, [isUsable, isNothingChosen, root]);
  const besideKey = JSON.stringify(projects?.open.map(({ path }) => path) ?? []);
  const gitLook = useGitLook();
  useEffect(() => {
    let isLeft = false;
    // For the branch under each name; one after another, as each asks Git.
    void (async () => {
      for (const path of JSON.parse(besideKey) as string[]) if (!isLeft) await projectDesk.seeStart(path);
    })();
    return () => void (isLeft = true);
  }, [besideKey, gitLook]);
  useEffect(() => void startedPrograms.look(), [nowMs]);

  // One that waits stands among the rows.
  const waiting = work.rows.flatMap((row) => (row.kind === 'session' ? [row.session] : []));
  // An agent that runs in a tab of the project's folder is the tab's, not one of a terminal elsewhere.
  const maybeInTabs = [...work.inside, ...work.elsewhere, ...waiting, ...(elsewhere ? [elsewhere] : [])].flatMap(({ agent }) => (agent.terminal === 'atlas' && agent.pid !== null ? [agent.pid] : []));
  const inTabsKey = maybeInTabs.join();
  useEffect(() => {
    if (inTabsKey !== '') void projectDesk.seePrograms();
  }, [inTabsKey, tabs.tabs, nowMs]);
  useSyncExternalStore(projectDesk.subscribe, projectDesk.programsSeen);
  const tabOf = ({ agent }: ListRow) => {
    // One of another project is told by its terminal, one of the project in front by its program.
    const itsProject = agent.worktreeId === null ? null : projectDesk.projectWith(agent.worktreeId);
    if (itsProject !== null) return { project: itsProject, id: agent.worktreeId! };
    return agent.terminal === 'atlas' && agent.pid !== null ? projectDesk.tabOf(agent.pid) : null;
  };
  const inTabs = work.inside.filter((session) => tabOf(session) !== null);
  return {
    /** What is written for a new task. */
    box,
    /** The project a new task is meant for; `null` where no other could be meant. */
    meant,
    project,
    opensTerminal,
    /** Its terminals fill the page. */
    isLarge,
    /** The page a new task starts on is shown. */
    isStartShown,
    tabs,
    startables,
    tabOf,
    placeOf: (session: ListRow) => tabOf(session)?.project ?? monitor.root,
    /** The agents that run in a tab of a project and wait for nothing. */
    inTabs,
    /** The agent whose tab fills the page. */
    agentInTab: isLarge && tabs.shown !== null ? ([...inTabs, ...waiting].find((session) => tabOf(session)?.id === tabs.shown)?.key ?? null) : null,
  };
}

export type ProjectInFront = ReturnType<typeof useProjectInFront>;
