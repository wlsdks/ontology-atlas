import { act, renderHook } from '@testing-library/react';
import type { MouseEvent } from 'react';
import { expect, it } from 'vitest';

import { rowsOf } from '@/widgets/work-monitor/model/ask/file-lines.fixture';

import { lineId } from '../../../model/work/line-notes';
import { taskNotes } from './task-notes';
import { type LineNotesParts, useLineNotes } from './use-line-notes';

const PARTS: LineNotesParts = {
  shown: { task: 'quick-drag', path: 'src/price.ts', answer: { is: 'opening' }, found: null, list: null },
  rows: rowsOf([' one', ' two', ' three']),
  opened: [],
  textRef: { current: null },
  bodyRef: { current: null },
};

/** A pointer on the number of a line, as the browser tells of it. */
function pointerOn(row: string, y: number): MouseEvent {
  const line = document.createElement('div');
  line.dataset.row = row;
  const number = line.appendChild(document.createElement('span'));
  number.dataset.number = '';
  return { target: number, button: 0, clientX: 4, clientY: y, timeStamp: 1000, preventDefault() {} } as unknown as MouseEvent;
}

it('takes every line of a drag that ends before the screen has followed it', () => {
  const { result } = renderHook(() => useLineNotes(PARTS));
  const { presses } = result.current;
  act(() => {
    presses.onMouseDown(pointerOn('1:1', 10));
    presses.onMouseMove(pointerOn('2:2', 30));
    presses.onMouseMove(pointerOn('3:3', 50));
    window.dispatchEvent(new Event('mouseup'));
  });
  expect(taskNotes.of('quick-drag').writing?.lines.map(lineId)).toEqual(['1:1', '2:2', '3:3']);
});
