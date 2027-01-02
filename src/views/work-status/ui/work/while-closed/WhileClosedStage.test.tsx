import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { DidMeanwhile } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import en from '../../../../../../messages/en.json';
import type { RowStanding } from '../../../model/talk/row-standing';
import { endOf } from '../came/came.fixture';
import type { TaskRow } from '../open/use-what-is-open';
import { WhileClosedStage, type WhileClosedStageProps } from './WhileClosedStage';

const sendToAgent = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
vi.mock('../left/send-to-agent', () => ({ sendToAgent, useTroubleWords: () => (why: string) => `not sent: ${why}` }));
vi.mock('../desk', () => ({ workDesk: { continueTask: vi.fn() } }));

const at = (minute: number) => new Date(Date.UTC(2027, 0, 2, 14, minute)).toISOString();
const DID: Record<string, DidMeanwhile> = {
  works: { kind: 'works' },
  finished: { kind: 'finished', at: at(30) },
  failed: { kind: 'failed', at: at(20) },
  asks: { kind: 'asks', askedAt: at(40), screen: ['─'.repeat(30), ' Bash command', '', '   pnpm deploy', '', ' Do you want to proceed?', ' ❯ 1. Yes'] },
  asksFirst: { kind: 'asks', askedAt: at(10), screen: ['Which one?'] },
};
const rowOf = (key: string): TaskRow => ({ kind: 'task', key, task: { ...startedTask, id: key, canContinue: true }, session: null, here: [] });
const onOpen = vi.fn();

function draw(keys: string[], patch: Partial<WhileClosedStageProps> = {}) {
  const stage = (more: Partial<WhileClosedStageProps> = {}) => (
    <IntlProvider locale="en" timeZone="UTC" messages={en}>
      <WhileClosedStage
        of={{ closedAt: at(0), openedAt: at(59), tasks: keys.map((key) => ({ task: key, terminal: key, did: DID[key]!, worked: [{ beganAt: at(0), endedAt: at(5) }] })) }}
        rows={keys.map(rowOf)}
        standings={{ standsOf: () => null, waits: () => false, ends: new Map([['finished', endOf()]]) }}
        nameOf={(row) => `name ${row.key}`}
        changesOf={(row) => (row.key === 'finished' ? { kind: 'read', base: 'main', files: [{ path: 'src/search.ts', was: null, lines: { kind: 'counted', added: 5, removed: 2 }, isUncommitted: true, changedAtMs: 1 }] } as never : null)}
        nowMs={Date.parse(at(59))}
        onOpen={onOpen}
        {...patch}
        {...more}
      />
    </IntlProvider>
  );
  const view = render(stage());
  return { again: (more: Partial<WhileClosedStageProps>) => view.rerender(stage(more)) };
}

const cards = () => screen.getAllByTestId('while-closed-task');
const names = () => cards().map((card) => within(card).getByRole('heading').textContent);
const pressOf = (name: string) => within(cards().find((card) => within(card).queryByText(name))!).queryByTestId('while-closed-act');

beforeEach(() => {
  onOpen.mockReset();
  sendToAgent.mockReset();
});

it('puts who waits longest first, each with the one press it needs', () => {
  draw(['works', 'finished', 'failed', 'asks', 'asksFirst']);
  expect(names()).toEqual(['name asksFirst', 'name asks', 'name failed', 'name finished', 'name works']);
  expect(cards().map((card) => within(card).queryByTestId('while-closed-act')?.dataset.act)).toEqual(['answer', 'answer', 'goOn', 'see', undefined]);
  expect(within(cards()[1]!).getByTestId('while-closed-screen')).toHaveTextContent('pnpm deploy');
  fireEvent.click(pressOf('name asks')!);
  fireEvent.click(pressOf('name finished')!);
  expect(onOpen.mock.calls.map(([row, act]) => [row.key, act])).toEqual([['asks', 'answer'], ['finished', 'see']]);
});

it('moves no card as a task goes on, so that no press lands on another one', () => {
  const { again } = draw(['works', 'asks']);
  const standsOf = (row: { key: string }): RowStanding | null => (row.key === 'asks' ? { is: 'works' } : { is: 'waits', ask: null });
  again({ standings: { standsOf, waits: (row) => row.key === 'works', ends: new Map() } });
  expect(names()).toEqual(['name asks', 'name works']);
  expect(pressOf('name asks')).toBeNull();
  expect(pressOf('name works')).toHaveAttribute('data-act', 'answer');
});

it('says under a failed one why Continue began nothing', async () => {
  sendToAgent.mockResolvedValue('limit');
  draw(['failed', 'works']);
  await act(async () => void fireEvent.click(pressOf('name failed')!));
  expect(sendToAgent).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent('not sent: limit');
});

it('leaves out a task that is no longer on the list', () => {
  draw(['asks', 'failed'], { rows: [rowOf('failed')] });
  expect(names()).toEqual(['name failed']);
});
