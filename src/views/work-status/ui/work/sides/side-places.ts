import type { Side, SideItem, Slot } from '../../../model/work/side-by-side';
import type { DeskState } from '../../../model/work/work-desk';
import type { TaskRow, WhatIsOpen } from '../open/use-what-is-open';
import { NO_SIDE, type SidePlace } from './use-side';

/** The side without the keyboard, with the row of its task. */
export interface OtherSide extends SideItem {
  side: Side;
  slot: Slot;
  row: TaskRow;
}

const isOfAgent = ({ tab }: SideItem) => tab === null;

/** What each of the two places of the middle draws, by the place. */
export function sidePlacesOf(open: WhatIsOpen, state: DeskState, other: OtherSide | null): readonly [SidePlace, SidePlace] {
  const alone: SidePlace = { open, shown: state.shown, holdsWeb: true, holdsFiles: true };
  const at = (here: SidePlace, there: SidePlace) => (state.slot === 0 ? ([here, there] as const) : ([there, here] as const));
  if (!other || !open.task) return at(alone, NO_SIDE);
  const ofOther = { elsewhere: null, row: other.row, task: other.row.task, isNothingChosen: false };
  if (other.task !== open.task.id) return at(alone, { ...alone, open: ofOther });
  // Of two terminals of one task the agent's has what belongs to the agent; of two plain ones the first has the browser tabs.
  const isOpenAgents = state.shown[other.task] === undefined;
  const isOtherAgents = isOfAgent(other);
  const openHoldsWeb = isOpenAgents || (!isOtherAgents && other.side === 'second');
  return at(
    { ...alone, holdsWeb: openHoldsWeb, holdsFiles: !isOtherAgents },
    { open: ofOther, shown: isOtherAgents ? {} : { [other.task]: other.tab! }, holdsWeb: !openHoldsWeb, holdsFiles: isOtherAgents },
  );
}
