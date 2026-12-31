import { act, renderHook, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import en from '../../../../../../messages/en.json';
import { ticketToStart } from '@/shared/lib/started-work/ticket-to-start';
import { ToastProvider } from '@/shared/ui/toast/toast';

import { boxOf, NEW_TASK, type StartBox } from '../../../model/work/start-boxes';
import type { DeskState } from '../../../model/work/work-desk';
import { useTicketToStart } from './use-ticket-to-start';

const PRESSED = { number: 'T-12', title: 'Show the heat', repository: '/shop/src' };
const WORDS = 'Show the heat\nTake ticket T-12 and do it.';

afterEach(() => {
  toast.dismiss();
  ticketToStart.take();
});

function arriveWith(text: string) {
  let boxes: Record<string, StartBox> = { [NEW_TASK]: { ...boxOf({}, NEW_TASK), text, project: '/till', branch: 'feat/till' } };
  const began: string[] = [];
  const desk = { read: () => ({ boxes }) as DeskState, editBox: (key: string, change: Partial<StartBox>) => void (boxes = { ...boxes, [key]: { ...boxOf(boxes, key), ...change } }) };
  const begin = (repository: string) => {
    began.push(repository);
    desk.editBox(NEW_TASK, { project: '/shop', branch: null });
    return '/shop';
  };
  const visit = () => renderHook(() => useTicketToStart(desk, begin), { wrapper: ({ children }) => <IntlProvider locale="en" messages={en}><ToastProvider>{children}</ToastProvider></IntlProvider> });
  return { visit, began, box: () => boxes[NEW_TASK]! };
}

it('puts the pressed ticket into the box of a new task once', () => {
  ticketToStart.press(PRESSED);
  const { visit, began, box } = arriveWith('');
  visit().unmount();
  expect(box()).toMatchObject({ text: WORDS, takes: { ticket: 'T-12', repository: '/shop/src', project: '/shop' } });
  visit();
  expect(began).toEqual(['/shop/src']);
});

it('gives back what the person had written there, with the project it was for', async () => {
  ticketToStart.press(PRESSED);
  const { visit, box } = arriveWith('half a thought');
  visit();
  expect(box().text).toBe(WORDS);
  const undo = await screen.findByRole('button', { name: en.workStatus.startWork.keep.undo });
  act(() => undo.click());
  expect(box()).toMatchObject({ text: 'half a thought', takes: null, project: '/till', branch: 'feat/till' });
});

it('leaves the box alone where no ticket was pressed', () => {
  const { visit, began, box } = arriveWith('half a thought');
  visit();
  expect(began).toEqual([]);
  expect(box().text).toBe('half a thought');
});
