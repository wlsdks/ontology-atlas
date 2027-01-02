import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { listRowsOf, waitsForPerson, type ListRow, type Monitor, type WorkRow, type WorkRows } from '@/widgets/work-monitor';

import { NEW_TASK } from '../../../model/work/start-boxes';
import { useTaskAddress } from '../../../model/work/use-task-address';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import { lastTaskOf, lastTwoOf, readLastTask, readLastTwo } from './last-task';

export type TaskRow = Extract<WorkRow, { kind: 'task' }>;

/** What is open: a place from the list's foot, a session of another terminal, a task, or nothing. It settles what opens first and follows the address and a choice made on another screen. */
export function useWhatIsOpen({ monitor, state, work }: { monitor: Monitor; state: DeskState; work: WorkRows }) {
  const { reading, selected, go, address } = monitor;
  // What is open from the list's foot, in the place of a task.
  const place = address.tab === 'sessions' ? null : address.tab;

  // What opens first is settled once, when both the tasks and who waits are known; from then on only a press opens.
  const isKnown = state.tasks !== null && !reading;
  const isShown = state.isPlaced || isKnown;
  useEffect(() => () => void workDesk.leave(), []);
  const selectedTask = work.rows.find((row) => row.kind === 'task' && state.takenOffAtMs[row.key] === undefined && row.session !== null && row.session.key === selected?.key)?.key ?? null;
  const longestWait = work.rows.find((row) => row.kind === 'task' && waitsForPerson(row.session))?.key ?? null;
  const newest = work.rows.find((row) => row.kind === 'task')?.key ?? NEW_TASK;
  // The first drawing shows it already: a row drawn for another one would slide away under the hand.
  const [lastTask] = useState(readLastTask);
  const isOpenable = (id: string) => id === NEW_TASK || work.rows.some((row) => row.kind === 'task' && row.key === id);
  // An entry that Back brought from another screen names its task.
  const named = !state.isPlaced && address.task !== null && isOpenable(address.task) ? address.task : null;
  const [lastTwo] = useState(readLastTwo);
  const two = state.beside === null && state.open === null ? lastTwoOf(lastTwo, state.tasks ?? []) : null;
  // Two that stood side by side stand so again, whoever waits: the list and the title bar tell of that one.
  const ofTwo = two?.open ?? (state.beside ? state.open : null);
  const opensFirst = selectedTask ?? named ?? ofTwo ?? longestWait ?? state.open ?? lastTaskOf(lastTask, state.tasks ?? [])?.id ?? newest;
  // A choice made on another screen is followed once: a session Monitor later finds in another folder moves no view.
  const followed = useRef<string | null>(null);
  const selectedKey = selected?.key ?? null;
  useLayoutEffect(() => {
    if (selectedKey === null) followed.current = null;
    else if (selectedTask && followed.current !== selectedKey) {
      followed.current = selectedKey;
      workDesk.openTask(selectedTask);
    }
    if (state.isPlaced || !isKnown) return;
    workDesk.openTask(opensFirst);
    if (two && opensFirst === two.open) workDesk.putOn(two.side, { task: two.beside, tab: null });
  }, [state.isPlaced, isKnown, selectedKey, selectedTask, opensFirst, two]);

  useTaskAddress({ address, open: state.isPlaced ? state.open : null, isListed: isOpenable, openTask: workDesk.openTask, nameTask: go.nameTask });

  // The agent of the open task that just ended is still the task's, not another terminal's; one started elsewhere never was.
  const isOpenTasks = work.rows.some((row) => row.kind === 'task' && row.key === state.open && row.session === null && selected !== null && !selected.agent.isVisitor && row.here.includes(selected.key));
  // Nor is it one whose task was just deleted or taken off, while the row under it opens.
  const isOfOneTakenOff = selected !== null && work.rows.some((row) => row.kind === 'task' && state.takenOffAtMs[row.key] !== undefined && row.here.includes(selected.key));
  useEffect(() => {
    if (isOfOneTakenOff) go.select(null);
  }, [isOfOneTakenOff, go]);
  const elsewhere = place === null && selected && !selectedTask && !isOpenTasks && !isOfOneTakenOff ? ([...work.elsewhere, ...listRowsOf(monitor.board, monitor.sessions)].find(({ key }) => key === selected.key) ?? null) : null;
  const openTask = state.isPlaced ? state.open : isKnown ? opensFirst : null;
  const row = elsewhere || place ? null : (work.rows.find((one): one is TaskRow => one.kind === 'task' && one.key === openTask) ?? null);
  const chosen = elsewhere?.key ?? row?.key ?? null;
  return {
    place,
    /** Both the tasks and who waits were read. */
    isKnown,
    isShown,
    /** The task whose terminals are open, also behind a place or a session. */
    openTask,
    elsewhere,
    row,
    task: row?.task ?? null,
    /** The key of the row that is open. */
    chosen,
    isNothingChosen: isShown && place === null && chosen === null,
    selectedKey,
    /** The person opened this session here, so it is no choice of another screen to follow. */
    opened: (session: string | null) => void (followed.current = session),
  };
}

export type WhatIsOpen = ReturnType<typeof useWhatIsOpen>;

/** What ended in the conversation the person is looking at is seen, in a task or in another terminal. Asked again on Monitor's clock, for the window that comes back to the front. */
export function useSeenInView({ elsewhere, row }: Pick<WhatIsOpen, 'elsewhere' | 'row'>, { nowMs, actions: { onSeen } }: Monitor) {
  const inView: ListRow | null = elsewhere ?? row?.session ?? null;
  const unseenKey = inView?.agent.state === 'finished' || inView?.agent.state === 'endedWithWork' ? inView.agent.seenKey : null;
  useEffect(() => {
    if (unseenKey && document.hasFocus()) onSeen(unseenKey);
  }, [unseenKey, onSeen, nowMs]);
}
