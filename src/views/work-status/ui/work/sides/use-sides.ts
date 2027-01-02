import { useState } from 'react';

import type { Monitor, WorkRow } from '@/widgets/work-monitor';
import { waitsForPerson } from '@/widgets/work-monitor';

import { openSideOf, pairOf, type Side, type SideItem, type Slot } from '../../../model/work/side-by-side';
import { shownPlainOf, stageTerminalOf } from '../../../model/work/task-terminals';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import type { Opening } from '../open/use-opening';
import { useSeenInView, type TaskRow, type WhatIsOpen } from '../open/use-what-is-open';
import type { PairForm } from '../panels/panels';
import { ofTask, webTabs } from '../web-desk';
import { useSideKeys } from './side-keys';
import { sidePlacesOf, type OtherSide } from './side-places';

/** The side without the keyboard, while a task is open and nothing fills the middle over it. */
export function useOtherSide(state: DeskState, open: WhatIsOpen, rows: readonly WorkRow[], monitor: Monitor): OtherSide | null {
  const pair = open.row && state.open === open.row.key ? pairOf(state) : null;
  const row = pair && state.takenOffAtMs[pair.task] === undefined ? rows.find((one): one is TaskRow => one.kind === 'task' && one.key === pair.task) : undefined;
  useSeenInView({ elsewhere: null, row: row ?? null }, monitor);
  return pair && row ? { ...pair, row } : null;
}

const paneOf = (slot: Slot) => document.querySelector<HTMLElement>(`[data-testid="work-sides"] > [data-work-side="${slot}"]:not([inert])`);

/** Gives the terminal of the open side the keyboard, or with `isAsked` the request that stands over it. */
function focusOpenSide({ isAsked = false } = {}): void {
  const { open, shown, slot, tasks } = workDesk.read();
  const task = tasks?.find(({ id }) => id === open);
  if (!task) return;
  const request = isAsked ? paneOf(slot)?.querySelector<HTMLElement>('[data-work-ask] h3[tabindex]') : null;
  if (request) return request.focus({ preventScroll: true });
  const front = webTabs.of(ofTask(task.id)).shown;
  const plain = shownPlainOf(task, shown);
  const other = pairOf(workDesk.read());
  // Of two terminals of one task the browser tabs may stand at the other side.
  if (front !== null && !(other?.task === task.id && other.tab === null)) {
    const tab = webTabs.of(ofTask(task.id)).tabs.find(({ id }) => id === front);
    if (tab && tab.page !== null && !tab.state?.trouble) return webTabs.focus(front);
    return paneOf(slot)?.querySelector('input')?.focus({ preventScroll: true });
  }
  const terminal = plain ?? stageTerminalOf(task);
  if (terminal) workDesk.terminal(terminal.id).focus();
}

export interface SidesParts {
  state: DeskState;
  open: WhatIsOpen;
  other: OtherSide | null;
  opening: Opening;
  /** How two stand, or would stand, in the middle as it is. */
  formOfTwo: PairForm;
}

/** The two sides of the middle and what moves them. One rule holds for all of it: the keyboard goes only where the person sends it. */
export function useSides({ state, open, other, opening, formOfTwo }: SidesParts) {
  const [asks, setAsks] = useState(0);
  const openSide = openSideOf(other ? state : { beside: null });
  const isOfOneTask = other !== null && other.task === open.task?.id;

  /** The side without the keyboard gets it. Moving the focus calls this again before the page is drawn anew, hence the desk's own word. */
  const go = (how?: { isAsked?: boolean }) => {
    if (!other || workDesk.read().slot !== state.slot) return;
    if (isOfOneTask) workDesk.cross();
    else opening.goOver(other.row);
    if (how) focusOpenSide(how);
  };
  const alone = (slot: Slot = state.slot) => {
    if (!other) return;
    if (slot !== state.slot) go();
    workDesk.standAlone();
    focusOpenSide();
  };
  /** Puts a tab of a task on a side; the keyboard stays, unless that side has it. */
  const put = (side: Side, item: SideItem) => {
    workDesk.putOn(side, item);
    focusOpenSide();
  };
  useSideKeys({
    canSplit: open.task !== null,
    form: other && formOfTwo,
    onSplit: () => setAsks((times) => times + 1),
    onGo: (side) => {
      if (side !== openSide) go({ isAsked: true });
    },
    onAlone: () => alone(),
  });
  return {
    other,
    form: other && formOfTwo,
    formOfTwo,
    places: sidePlacesOf(open, state, other),
    openSide,
    openSlot: state.slot,
    sideOf: (slot: Slot): Side => (other ? (slot === other.slot ? other.side : openSide) : 'first'),
    /** How often the key asked for the menu that puts one beside. */
    splitAsks: asks,
    /** The keyboard or a press came to what stands in `slot`. */
    enter: (slot: Slot) => {
      if (other && slot === other.slot) go();
    },
    /** A press in the title bar over a side leads to it, and gives it the keyboard as a press in it does. */
    press: (slot: Slot) => {
      if (other && slot === other.slot) go({});
    },
    focusOpen: () => focusOpenSide(),
    alone,
    put,
    /** A row goes on a side with the tab it had; what waits for the person stands in its agent's. */
    putRow: (side: Side, row: TaskRow) => {
      if (side === openSide) return opening.openRow(row);
      put(side, { task: row.key, tab: waitsForPerson(row.session) ? null : (shownPlainOf(row.task, state.shown)?.id ?? null) });
    },
    swap: () => {
      workDesk.swap();
      focusOpenSide();
    },
    /** A new terminal in the folder of the task at the left, or above. */
    openTerminal: async () => {
      const task = (other?.side === 'first' ? other.task : open.task?.id) ?? null;
      if (task === null) return;
      focusOpenSide();
      await workDesk.openTerminalOn('second', task);
      if (openSideOf(workDesk.read()) === 'second') focusOpenSide();
    },
  };
}

export type SidesMoves = ReturnType<typeof useSides>;
