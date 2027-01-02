import { beforeEach, expect, it, vi } from 'vitest';

import type { DidMeanwhile, WhileClosed } from '@/shared/contract/task-asks';
import { invokeOf } from '@/tests/helpers/fake-operations';

const answer = { whileClosed: null as WhileClosed | null, asked: 0, fails: false };
const invoke = vi.hoisted(() => vi.fn<(command: string, input?: unknown) => Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const kept = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/shared/lib/preferences/preference-storage/browser-storage', () => ({ readStoredJson: (key: string) => kept.get(key), writeStoredJson: (key: string, value: unknown) => Boolean(kept.set(key, value)) }));

import { askWhileClosed, forgetWhileClosed, leadsTo, shownOf } from './while-closed';

const at = (minute: number) => new Date(Date.UTC(2027, 0, 2, 14, minute)).toISOString();
const closedFor = (minutes: number, ...did: DidMeanwhile['kind'][]): WhileClosed => ({
  closedAt: at(0),
  openedAt: at(minutes),
  tasks: did.map((kind, index) => ({ task: `t${index}`, terminal: `a${index}`, did: { kind, at: at(1), askedAt: at(1), screen: [] } as unknown as DidMeanwhile, worked: [] })),
});

beforeEach(() => {
  kept.clear();
  forgetWhileClosed();
  Object.assign(answer, { whileClosed: null, asked: 0, fails: false });
  invoke.mockImplementation(invokeOf({
    task_while_closed: () => {
      answer.asked += 1;
      if (answer.fails) return { refused: { code: 'deadline-passed', class: 'not-now', retry: { kind: 'ask' } } };
      return { whileClosed: answer.whileClosed };
    },
  }));
});

it('tells a page of several tasks, the one task itself, and nothing where nothing happened', () => {
  expect(shownOf(closedFor(30, 'asks', 'works', 'rested'))).toMatchObject({ is: 'page', of: { tasks: [{ task: 't0' }, { task: 't1' }] } });
  expect(shownOf(closedFor(30, 'rested', 'finished'))).toEqual({ is: 'task', task: 't1' });
  expect(shownOf(closedFor(30, 'works', 'works', 'rested'))).toBeNull();
  expect(shownOf(closedFor(30))).toBeNull();
  expect(shownOf(null)).toBeNull();
});

it('leaves the person where they were after a restart of a moment', () => {
  expect(shownOf({ ...closedFor(0, 'asks', 'asks'), openedAt: new Date(Date.parse(at(0)) + 59_000).toISOString() })).toBeNull();
});

it('leads there once for each time Atlas was closed', async () => {
  answer.whileClosed = closedFor(30, 'asks', 'works');
  await askWhileClosed();
  expect(leadsTo()).toMatchObject({ is: 'page' });
  expect(leadsTo()).toBeNull();
  forgetWhileClosed();
  answer.whileClosed = { ...answer.whileClosed, closedAt: at(5), openedAt: at(40) };
  await askWhileClosed();
  expect(leadsTo()).toMatchObject({ is: 'page' });
});

it('asks again after an answer that failed, and not after one that came', async () => {
  answer.fails = true;
  await askWhileClosed();
  answer.fails = false;
  await askWhileClosed();
  await askWhileClosed();
  expect(answer.asked).toBe(2);
});
