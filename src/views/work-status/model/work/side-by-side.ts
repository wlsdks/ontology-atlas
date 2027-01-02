import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { NEW_TASK } from './start-boxes';
import { plainTerminalsOf } from './task-terminals';

/** The left or upper one, and the right or lower one. */
export type Side = 'first' | 'second';
/** Which of the two places of the page draws it. A swap or a step across changes neither, so no terminal is drawn anew. */
export type Slot = 0 | 1;

/** One terminal of a task, by its tab; `null` for the tab of the agent. */
export interface SideItem {
  task: string;
  tab: string | null;
}

export interface Beside extends SideItem {
  side: Side;
  /** The task that stood opposite, while the page of a new task or a project's folder fills the middle. */
  away: string | null;
}

/** What stands in the middle. `open` is the task on the side with the keyboard, and everything on the screen follows it. */
export interface Sides {
  open: string | null;
  /** The plain terminal whose tab is chosen, by task; without one the tab of the agent is. */
  shown: Readonly<Record<string, string>>;
  slot: Slot;
  /** The side without the keyboard; `null` while one fills the middle. Its `tab` counts only where both are of one task, for `shown` holds one a task. */
  beside: Beside | null;
}

export const oppositeOf = (side: Side): Side => (side === 'first' ? 'second' : 'first');
const flip = (slot: Slot): Slot => (slot === 0 ? 1 : 0);
const isSame = (one: SideItem, other: SideItem) => one.task === other.task && one.tab === other.tab;

export function showing(shown: Sides['shown'], { task, tab }: SideItem): Sides['shown'] {
  const { [task]: _before, ...others } = shown;
  return tab === null ? others : { ...others, [task]: tab };
}

const openItem = ({ open, shown }: Sides): SideItem | null => (open === null || open === NEW_TASK ? null : { task: open, tab: shown[open] ?? null });
const besideItem = ({ open, shown, beside }: Sides): SideItem | null =>
  beside && { task: beside.task, tab: beside.task === open || beside.task === beside.away ? beside.tab : (shown[beside.task] ?? null) };

/** Where the side with the keyboard stands. */
export const openSideOf = ({ beside }: Pick<Sides, 'beside'>): Side => (beside ? oppositeOf(beside.side) : 'first');

/** The side without the keyboard, while two stand in the middle. */
export const pairOf = (sides: Sides): (SideItem & { side: Side; slot: Slot }) | null => {
  const item = openItem(sides) && besideItem(sides);
  return item && { ...item, side: sides.beside!.side, slot: flip(sides.slot) };
};

/** The keyboard goes over to the other side; nothing else moves. */
export function cross(sides: Sides): Sides {
  const [from, to] = [openItem(sides), besideItem(sides)];
  if (!from || !to) return sides;
  return { open: to.task, shown: showing(sides.shown, to), slot: flip(sides.slot), beside: { ...from, side: openSideOf(sides), away: null } };
}

/** The two change places, and the keyboard goes along with its terminal. */
export const swap = (sides: Sides): Sides => (sides.beside ? { ...sides, beside: { ...sides.beside, side: oppositeOf(sides.beside.side) } } : sides);

/** The side with the keyboard fills the middle. */
export const onlyOpen = (sides: Sides): Sides => ({ ...sides, beside: null });

/** The side without it does. */
const onlyBeside = (sides: Sides): Sides => {
  const to = besideItem(sides);
  return to ? { open: to.task, shown: showing(sides.shown, to), slot: flip(sides.slot), beside: null } : sides;
};

/** Puts `item` on `side`. What stands opposite already changes places with it, and only on its own side does the keyboard go into it. */
export function putOn(sides: Sides, side: Side, item: SideItem): Sides {
  const [open, other] = [openItem(sides), besideItem(sides)];
  if (!open) return sides;
  if (side !== openSideOf(sides)) {
    if (isSame(item, open)) return swap(sides);
    return { ...sides, shown: item.task === open.task ? sides.shown : showing(sides.shown, item), beside: { ...item, side, away: null } };
  }
  if (other && isSame(item, other)) return swap(sides);
  const held = other ? showing(sides.shown, other) : sides.shown;
  return { ...sides, open: item.task, shown: showing(held, item), beside: other && { ...sides.beside!, tab: other.tab } };
}

/** Opens a task on the side with the keyboard, or goes over to it where it stands at the other. */
export function openTask(sides: Sides, task: string): Sides {
  const { open, beside } = sides;
  if (!beside) return { ...sides, open: task };
  const was = open === NEW_TASK ? beside.away : open;
  // The pair waits behind a page that fills the middle.
  if (task === NEW_TASK) return { ...sides, open: task, beside: { ...beside, tab: besideItem(sides)!.tab, away: was } };
  if (task === was) return { ...sides, open: task, beside: { ...beside, away: null } };
  if (was === null) return { ...sides, open: task, beside: null };
  if (task === beside.task) return cross({ ...sides, open: was });
  return { ...sides, open: task, shown: beside.task === was ? showing(sides.shown, { ...beside, task: was }) : sides.shown, beside: { ...beside, away: null } };
}

/** Chooses a tab of a task. */
export function showTab(sides: Sides, item: SideItem): Sides {
  const other = pairOf(sides);
  if (other && item.task === sides.open && isSame(item, other)) return cross(sides);
  return { ...sides, shown: showing(sides.shown, item) };
}

/** A task leaves the list: its side goes to the other, and with neither left `instead` opens. */
export function without(sides: Sides, task: string, instead: string): Sides {
  const { open, beside } = sides;
  if (beside?.task === task) return { ...sides, open: open === task ? instead : open, beside: null };
  if (open === task) return beside ? onlyBeside(sides) : { ...sides, open: instead };
  return beside?.away === task ? { ...sides, beside: null } : sides;
}

/** What is left of the two once the list was read again: a task that is gone gives its side up, a tab that is gone gives way to its agent's. */
export function settled(sides: Sides, tasks: readonly StartedTask[]): Sides {
  const listed = (id: string | null) => tasks.find((task) => task.id === id);
  const { open, beside } = sides;
  const isOpenGone = open !== null && open !== NEW_TASK && !listed(open);
  const other = beside && listed(beside.task);
  if (!beside) return isOpenGone ? { ...sides, open: null } : sides;
  if (!other) return { ...sides, open: isOpenGone ? null : open, beside: null };
  if (isOpenGone) return onlyBeside(sides);
  if (beside.away !== null && !listed(beside.away)) return { ...sides, beside: null };
  if (beside.task !== open) return sides;
  const standing = (tab: string | null) => (plainTerminalsOf(other).some(({ id }) => id === tab) ? tab : null);
  const tab = standing(beside.tab);
  if (tab === standing(sides.shown[open] ?? null)) return { ...sides, beside: null };
  return tab === beside.tab ? sides : { ...sides, beside: { ...beside, tab } };
}
