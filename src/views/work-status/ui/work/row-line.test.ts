import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { early, endOf } from './came/came.fixture';
import { cameInRow } from './row-line';

const over: StartedTask = { ...startedTask, terminals: [] };
const resting = { session: null, spell: { doing: 'rests', isReopened: false }, stands: null, waits: false, isStopping: false } as const;

it('tells what came of a task only while its agent rests in a folder that is there', () => {
  expect(cameInRow(over, endOf(), resting)?.isUnread).toBe(true);
  expect(cameInRow(over, undefined, resting)).toBeNull();
  expect(cameInRow(startedTask, endOf(), { ...resting, stands: { is: 'works' } })).toBeNull();
  expect(cameInRow(over, endOf(), { ...resting, waits: true })).toBeNull();
  expect(cameInRow(over, endOf(), { ...resting, isStopping: true })).toBeNull();
  expect(cameInRow({ ...over, place: { is: 'gone' } as StartedTask['place'] }, endOf(), resting)).toBeNull();
});

it('leaves a task that was opened again as it stands, unless what came of it is unread', () => {
  const reopened = { ...resting, spell: { doing: 'rests', isReopened: true }, stands: { is: 'stopped', atMs: null } } as const;
  expect(cameInRow(startedTask, endOf(), reopened)?.isUnread).toBe(true);
  expect(cameInRow(startedTask, endOf({ settled: 'read' }), reopened)).toBeNull();
  expect(cameInRow(startedTask, endOf({ how: early('by-the-person') }), reopened)).toBeNull();
});
