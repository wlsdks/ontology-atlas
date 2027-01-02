import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

import { useOpenArrivingTask, waitsForPerson, type ListRow, type Monitor, type WorkRow } from '@/widgets/work-monitor';

import { isSameProject } from '../../../model/work/added-projects';
import type { WentOnIn } from '../../../model/work/go-on-here';
import { meantFor, NEW_TASK } from '../../../model/work/start-boxes';
import type { TaskProjects } from '../../../model/work/task-projects';
import { shownPlainOf, stageTerminalOf } from '../../../model/work/task-terminals';
import type { DeskState } from '../../../model/work/work-desk';
import { projectDesk, startedPrograms, workDesk } from '../desk';
import { listProject } from '../list/list-project';
import { useTicketToStart } from '../start/use-ticket-to-start';
import type { ProjectInFront } from '../terminals/use-project-in-front';
import { ofProject, ofTask, webTabs } from '../web-desk';
import type { TaskRow, WhatIsOpen } from './use-what-is-open';

export interface OpeningParts {
  monitor: Monitor;
  state: DeskState;
  rows: readonly WorkRow[];
  root: string;
  projects: TaskProjects | null;
  open: WhatIsOpen;
  front: ProjectInFront;
  /** The repository on show is the one to look in for what was pressed in the menu bar. */
  isWhereArrived: boolean;
  /** A row was pressed that gives this terminal the keyboard. */
  onTerminal: (terminal: string | null) => void;
}

/** Each way something comes to be open: a press on a row or a project, a new task, and what another screen or the menu bar sent here. */
export function useOpening({ monitor, state, rows, root, projects, open: { place, chosen, elsewhere, task, selectedKey, opened }, front: { box, meant, tabOf }, isWhereArrived, onTerminal }: OpeningParts) {
  const { go, address } = monitor;
  // Of the form on the page; `null` until something was chosen, so a first arrival is told from a pane that emptied by itself.
  const [presses, setPresses] = useState<number | null>(null);
  const countPress = () => setPresses((before) => (before ?? 0) + 1);
  const [chosenBefore, setChosenBefore] = useState<string | null>(null);
  if (chosenBefore !== chosen) {
    setChosenBefore(chosen);
    // What was open may go by itself: the box then takes no typing meant for it.
    if (chosen !== null) setPresses(0);
  }

  /**
   * The session the person opened last, for a press that ends later. Told by the address: one that goes on in a task
   * leaves the list with a read of its own, which may come before the press ends.
   */
  const onShow = useRef<string | null>(null);
  useLayoutEffect(() => {
    onShow.current = place ? null : address.session;
    return () => void (onShow.current = null);
  }, [place, address.session]);

  const select = (session: ListRow | null) => {
    const key = session?.key ?? null;
    if (place) go.openTab('sessions', { session: key });
    else if (key !== selectedKey || key !== address.session) go.select(key);
  };
  /** Before `next` opens: what is on show stays behind for Back. The page of a new task is only passed through, and a place makes its own entry. */
  const stepTo = (next: string) => {
    if (place === null && chosen !== null && chosen !== next) go.step();
  };
  /** To a task that stands in the middle already, so Back has nothing to lead back to. */
  const goOver = (row: TaskRow) => {
    opened(row.session?.key ?? null);
    workDesk.openTask(row.key);
    // Only Monitor's own sessions have a place in the address.
    select(monitor.sessions.some(({ key }) => key === row.session?.key) ? row.session : null);
  };
  const openTask = (row: TaskRow) => {
    stepTo(row.key);
    goOver(row);
  };
  /** One the list may not show yet, such as a task that just started. */
  const openTaskById = (id: string) => {
    const row = rows.find(({ key }) => key === id);
    if (row?.kind === 'task') return openTask(row);
    workDesk.openTask(id);
    select(null);
  };
  /** The terminals of a project's own folder over the whole page. */
  const showProject = (path: string, tab?: string) => {
    workDesk.openTask(NEW_TASK);
    select(null);
    if (tab !== undefined) projectDesk.choose(path, tab);
    projectDesk.enlarge(path);
    if (webTabs.of(ofProject(path)).shown === null) projectDesk.focus(path);
  };
  const openProject = (path: string, tab?: string) => {
    stepTo(NEW_TASK);
    showProject(path, tab);
  };
  const projectOnShow = task ? projects?.open.find(({ path }) => isSameProject(path, task.repository))?.path : undefined;
  /** The page a task starts on, with the cursor in its sentence. */
  const startNew = (pressed?: string) => {
    // With no project pressed it is meant for the one of the work on show, unless a sentence already waits for another.
    const path = pressed ?? (box.text.trim() === '' ? projectOnShow : undefined);
    if (path !== undefined && path !== (meant ?? root)) workDesk.editBox(NEW_TASK, meantFor(path));
    stepTo(NEW_TASK);
    projectDesk.enlarge(null);
    workDesk.openTask(NEW_TASK);
    select(null);
    countPress();
  };
  const addProject = (picked: string) => {
    const project = listProject(picked, root, projects);
    startNew(project);
    return project;
  };
  useTicketToStart(workDesk, addProject);
  // One chosen from elsewhere, as in the menu bar, goes to its tab as well. No step: Back would lead here again.
  const chosenTab = elsewhere && tabOf(elsewhere);
  const chosenTabId = chosenTab?.id ?? null;
  const leadToTab = useEffectEvent(() => {
    if (chosenTab) showProject(chosenTab.project, chosenTab.id);
  });
  useEffect(() => {
    if (chosenTabId !== null) leadToTab();
  }, [chosenTabId]);
  const openRow = (row: WorkRow) => {
    if (row.kind === 'session') {
      const tab = tabOf(row.session);
      if (tab !== null) return openProject(tab.project, tab.id);
      stepTo(row.key);
      return select(row.session);
    }
    openTask(row);
    // What waits for the person stands in its agent's tab.
    if (waitsForPerson(row.session)) workDesk.showTerminal(row.key, null);
    const terminal = shownPlainOf(row.task, workDesk.read().shown) ?? stageTerminalOf(row.task);
    if (terminal && webTabs.of(ofTask(row.key)).shown === null) workDesk.terminal(terminal.id).focus();
    onTerminal(terminal?.id ?? null);
  };

  useOpenArrivingTask(isWhereArrived, state.isPlaced ? state.tasks : null, (id) => {
    const row = rows.find(({ key }) => key === id);
    if (row?.kind !== 'task') return;
    openTask(row);
    workDesk.showTerminal(id, null);
  });

  return {
    presses,
    /** One more press that leads to the sentence of the form on the page. */
    countPress,
    openRow,
    openTask,
    goOver,
    openTaskById,
    /** The task or the terminal that a session outside went on in, unless the person opened something else meanwhile. */
    async wentOnIn(where: WentOnIn, { key: session, name }: Pick<ListRow, 'key' | 'name'>) {
      if (where.is === 'task') {
        if (onShow.current !== session) return;
        workDesk.openTask(where.task);
        return select(null);
      }
      const path = projects?.open.find((project) => isSameProject(project.path, where.folder))?.path ?? where.folder;
      startedPrograms.start(where.terminal, { line: '', name, agent: 'claudeCode', goesOnWith: session });
      // Rust opened it, so the tabs of the folder do not have it yet.
      await projectDesk.look(path);
      if (onShow.current === session) showProject(path, where.terminal);
    },
    openProject,
    startNew,
    addProject,
  };
}

export type Opening = ReturnType<typeof useOpening>;
