import { expect, it } from 'vitest';

import { pairOf, putOn, type Side, type Sides } from '../../../model/work/side-by-side';
import type { DeskState } from '../../../model/work/work-desk';
import type { TaskRow, WhatIsOpen } from '../open/use-what-is-open';
import { sidePlacesOf } from './side-places';

const row = { key: 'a', task: { id: 'a' } } as TaskRow;
const open = { row, task: row.task } as WhatIsOpen;
/** Of the task `a` its terminal `one` has the keyboard, and another of its tabs stands beside it. */
const standing = (shown: string | null, side: Side, tab: string | null) => {
  const state = putOn({ open: 'a', shown: shown ? { a: shown } : {}, slot: 0, beside: null } satisfies Sides, side, { task: 'a', tab }) as DeskState;
  const [here, there] = sidePlacesOf(open, state, { ...pairOf(state)!, row });
  return { web: [here.holdsWeb, there.holdsWeb], files: [here.holdsFiles, there.holdsFiles] };
};

it('gives the browser tabs and the files of a task to one of its two terminals, the agent before the others', () => {
  expect(standing(null, 'second', 'one')).toEqual({ web: [true, false], files: [true, false] });
  expect(standing('one', 'second', null)).toEqual({ web: [false, true], files: [false, true] });
  expect(standing('one', 'second', 'two').web).toEqual([true, false]);
});
