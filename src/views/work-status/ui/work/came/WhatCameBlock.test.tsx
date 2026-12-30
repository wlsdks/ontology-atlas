import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TaskEnd } from '@/shared/contract/task-asks';

import en from '../../../../../../messages/en.json';
import { early, endOf, lineOf, none, notSaid, NOW_MS, reportOf, told } from './came.fixture';
import { WhatCameBlock } from './WhatCameBlock';

const focus = { isInFront: true };
beforeEach(() => {
  vi.useFakeTimers({ now: NOW_MS });
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focus.isInFront);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  focus.isInFront = true;
});

const [onSettle, press] = [vi.fn(), vi.fn()];
const drawn = (end: TaskEnd, isBack = false, isSaidBeside = false) => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <WhatCameBlock end={end} isBack={isBack} isSaidBeside={isSaidBeside} nowMs={NOW_MS} files={{ listed: ['src/total.mjs'], openPath: null, press }} titleOf={(concept) => `Title of ${concept}`} onSettle={onSettle} />
  </IntlProvider>
);
const draw = (end: TaskEnd) => {
  onSettle.mockClear();
  press.mockClear();
  return render(drawn(end));
};
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const block = () => screen.getByTestId('work-came');

it('does not say of an agent that runs again that it is gone, only how old its words are', () => {
  const end = endOf({ how: early('agent-left') });
  const { rerender } = draw(end);
  expect(screen.getByTestId('work-came-how')).toHaveTextContent('Closed 12 min ago while working');
  rerender(drawn(end, true));
  expect(screen.getByTestId('work-came-how')).toHaveTextContent(/^12 min ago$/);
});

it('is read once it stood for a second in the window in front, and not before', () => {
  focus.isInFront = false;
  draw(endOf());
  pass(5000);
  expect(onSettle).not.toHaveBeenCalled();
  focus.isInFront = true;
  fireEvent.focus(window);
  pass(999);
  expect(onSettle).not.toHaveBeenCalled();
  pass(1);
  expect(onSettle.mock.calls).toEqual([['end-1', 'read']]);
  pass(5000);
  expect(onSettle).toHaveBeenCalledOnce();
});

it('gives an end that comes meanwhile its own second', () => {
  const { rerender } = draw(endOf());
  pass(900);
  rerender(drawn(endOf({ id: 'end-2' })));
  pass(900);
  expect(onSettle).not.toHaveBeenCalled();
  pass(100);
  expect(onSettle.mock.calls).toEqual([['end-2', 'read']]);
});

it('folds as it is put away, opens again to look, and opens anew for a newer end', () => {
  const { rerender } = draw(endOf());
  fireEvent.click(screen.getByTestId('work-came-fold'));
  expect(onSettle.mock.calls).toEqual([['end-1', 'put-away']]);
  expect(screen.queryByTestId('work-came-text')).toBeNull();
  rerender(drawn(endOf({ settled: 'put-away' })));
  pass(2000);
  fireEvent.click(screen.getByTestId('work-came-fold'));
  expect(screen.getByTestId('work-came-text')).toBeInTheDocument();
  pass(2000);
  expect(onSettle).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByTestId('work-came-fold'));
  rerender(drawn(endOf({ id: 'end-2' })));
  expect(screen.getByTestId('work-came-text')).toBeInTheDocument();
});

it('stays put away where the person comes back to it', () => {
  draw(endOf({ settled: 'put-away' }));
  expect(screen.queryByTestId('work-came-text')).toBeNull();
  pass(2000);
  expect(onSettle).not.toHaveBeenCalled();
});

it('opens the listed path of a file that is named by its last name alone', () => {
  draw(endOf({ told: { kind: 'words', text: 'The rule is in `total.mjs:12`.', whole: 'yes' } }));
  fireEvent.click(screen.getByTestId('work-came-file'));
  expect(press.mock.calls).toEqual([['src/total.mjs']]);
});

it('presses a named file as the list does, and only one of the list', () => {
  draw(endOf({ told: { kind: 'report', report: reportOf({ leftOut: told(lineOf('`src/total.mjs` and `src/history.tsx`', [{ kind: 'file', path: 'src/total.mjs' }, { kind: 'file', path: 'src/history.tsx' }])) }) } }));
  const files = screen.getAllByTestId('work-came-file');
  expect(files.map(({ textContent }) => textContent)).toEqual(['total.mjs']);
  fireEvent.click(files[0]!);
  expect(press.mock.calls).toEqual([['src/total.mjs']]);
  expect(screen.getByTitle('src/history.tsx').tagName).toBe('SPAN');
});

it.each(['report', 'words'] as const)('writes what the agent said as text alone, in a %s', (kind) => {
  const text = '<img src=x onerror=alert(1)> ![p](https://example.com/p.png) [go](https://example.com) safe\u202Egnp.exe\u0007';
  draw(endOf({ told: kind === 'words' ? { kind, text, whole: 'yes' } : { kind, report: reportOf({ leftOut: told(text) }) } }));
  expect(block().querySelectorAll('a, img')).toHaveLength(0);
  expect(block()).toHaveTextContent('<img src=x onerror=alert(1)> ![p](https://example.com/p.png) [go](https://example.com) safeU+202Egnp.exeU+0007');
  expect(block().textContent).not.toMatch(/[\u202E\u0007]/);
});

it('says that there is nothing and that nothing was said in different words', () => {
  draw(endOf({ told: { kind: 'report', report: reportOf({ leftOut: none, notChecked: notSaid }) } }));
  const [leftOut, notChecked] = screen.getAllByTestId('work-came-section');
  expect(leftOut).toHaveTextContent('Left outsays none');
  expect(notChecked).toHaveTextContent('Not checkednot said');
});

it('shows no count anywhere in a report that was cut, also not of the lines that are folded', () => {
  const lines = told('a', 'b', 'c', 'd', 'e', 'f');
  draw(endOf({ at: 'never', how: { kind: 'before-its-end', why: 'not-heard' }, told: { kind: 'report', report: reportOf({ leftOut: lines, notChecked: lines, decided: lines, did: lines, whole: 'no' }) } }));
  expect(block().textContent).not.toMatch(/\d/);
  fireEvent.click(screen.getAllByTestId('work-came-more')[0]!);
  expect(screen.getAllByTestId('work-came-line').slice(0, 6).map(({ textContent }) => textContent)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
});

it('folds the words the conversation beside it says, and never what Atlas adds to them', () => {
  const plain = { ...endOf({ told: { kind: 'words', text: 'All is done.', whole: 'yes' } }), report: 'no' as const };
  const { rerender } = render(drawn(plain, false, true));
  expect(screen.getByTestId('work-came-fold')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('work-came-text')).toBeNull();
  rerender(drawn({ ...plain, came: { ...plain.came, how: { kind: 'at-rest', stillRuns: 'maybe' } } }, false, true));
  expect(screen.getByTestId('work-came-lines')).toBeVisible();
  expect(block()).not.toHaveTextContent('All is done.');
  fireEvent.click(screen.getByTestId('work-came-fold'));
  expect(block()).toHaveTextContent('All is done.');
});
