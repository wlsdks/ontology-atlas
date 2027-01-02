import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { CheckRun, ChecksSeen } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import en from '../../../../../../messages/en.json';
import ko from '../../../../../../messages/ko.json';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { NOW_MS, runOf, seenOf } from './came.fixture';
import { SeenChecksCard, type SeenChecksCardProps } from './SeenChecksCard';

beforeEach(() => void vi.useFakeTimers({ now: NOW_MS }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const passed = (tests: number | null = null): CheckRun['outcome'] => ({ kind: 'passed', tests });
const file = (path: string, minutes: number, kind = 'code') => ({ path, kind, how: { kind: 'edited' }, changedAt: new Date(NOW_MS - minutes * 60_000).toISOString() });
const read = (...files: ReturnType<typeof file>[]) => ({ kind: 'read', landed: 'not-seen', files }) as unknown as TaskChangesRead;
const EDITED = read(file('src/cart.ts', 30));

const draw = (checks: ChecksSeen, { changes = EDITED as TaskChangesRead | null, isWorking = false, locale = 'en' as 'en' | 'ko', asks = null as SeenChecksCardProps['asks'] } = {}) =>
  render(
    <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="UTC">
      <SeenChecksCard checks={checks} changes={changes} isWorking={isWorking} nowMs={NOW_MS} asks={asks} />
    </IntlProvider>,
  );
const card = () => screen.getByTestId('work-checks');

it('keeps what passed after the last edit to one line, whose commands a press shows', () => {
  draw(seenOf([runOf('test', passed(42), 10), runOf('lint', passed(), 9, 'pnpm lint')]));
  expect(card()).toHaveTextContent(/^Atlas saw 42 tests, lint pass$/);
  fireEvent.click(screen.getByTestId('work-checks-passed'));
  expect(card()).toHaveTextContent('Tests, 42 passed');
  expect(screen.getAllByTestId('work-checks-command').map((one) => one.textContent)).toEqual(['pnpm test -- cart', 'pnpm lint']);
});

it('names a failure and the file that changed after a check, each with its command', () => {
  draw(seenOf([runOf('test', { kind: 'failed', tests: 1 }, 10), runOf('typecheck', passed(), 40, 'tsc')]));
  expect(screen.getAllByTestId('work-checks-row').map((row) => row.dataset.stands)).toEqual(['failed', 'outdated']);
  expect(card()).toHaveTextContent('1 test failed');
  expect(card()).toHaveTextContent('cart.ts changed after type check');
});

it('does not hide that the outdated run had failed', () => {
  draw(seenOf([runOf('test', { kind: 'failed', tests: 2 }, 40)]), { locale: 'ko' });
  expect(card()).toHaveTextContent('테스트 실패 뒤에 cart.ts 바뀜');
});

it('says that no test ran beside a type check that passed', () => {
  draw(seenOf([runOf('typecheck', passed(), 10, 'tsc')]));
  expect(card()).toHaveTextContent('No test run');
  expect(card()).toHaveTextContent('Type check passed');
});

it('says that it saw no check only of code, by an agent at rest, and counts commands only where it heard them all', () => {
  const { unmount } = draw(seenOf([]));
  expect(card()).toHaveTextContent('Atlas saw no check in 14 commands');
  unmount();
  const ranNothing = draw(seenOf([], { commands: 0 }));
  expect(card()).toHaveTextContent('Atlas saw no checkChecks inside');
  ranNothing.unmount();
  const parts = draw(seenOf([], { heard: 'parts' }));
  expect(card()).toHaveTextContent('Atlas saw no checkAtlas did not hear all of this work.');
  parts.unmount();
  for (const options of [{ isWorking: true }, { changes: read(file('README.md', 30, 'docs')) }, { changes: read() }, { changes: null }]) {
    const one = draw(seenOf([]), options);
    expect(screen.queryByTestId('work-checks')).toBeNull();
    one.unmount();
  }
});

it('asks the agent to repair a failure in one press, once for each turn', async () => {
  const onContinue = vi.fn(async () => 'terminal');
  const asksOf = (turn: string) => ({ task: { ...startedTask, terminals: [], canContinue: true }, turn, onContinue });
  const failed = seenOf([runOf('test', { kind: 'failed', tests: 1 }, 10)]);
  const { unmount } = draw(failed, { asks: asksOf('one') });
  act(() => vi.advanceTimersByTime(1_000));
  await act(async () => void fireEvent.click(screen.getByTestId('work-checks-ask')));
  expect(onContinue).toHaveBeenCalledExactlyOnceWith('The last run failed: tests. Find out why, fix it and run it again.');
  expect(screen.queryByTestId('work-checks-ask')).toBeNull();
  unmount();
  const again = draw(failed, { asks: asksOf('one') });
  expect(screen.queryByTestId('work-checks-ask'), 'leaving the task and coming back does not ask twice').toBeNull();
  again.unmount();
  const next = draw(failed, { asks: asksOf('two') });
  expect(screen.getByTestId('work-checks-ask')).toBeInTheDocument();
  next.unmount();
  draw(seenOf([runOf('test', passed(), 10)]), { asks: asksOf('two') });
  expect(screen.queryByTestId('work-checks-ask')).toBeNull();
});

it('tells in the opened line that files were removed after a check that passed', () => {
  const run = runOf('test', passed(), 10);
  draw(seenOf([run], { tookAwayAt: new Date(NOW_MS - 60_000).toISOString() }));
  expect(screen.queryByTestId('work-checks-removal')).toBeNull();
  fireEvent.click(screen.getByTestId('work-checks-passed'));
  expect(screen.getByTestId('work-checks-removal')).toHaveTextContent('Files were removed or moved after this.');
});
