import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { lastTwoOf } from './last-task';

const tasks = ['a', 'b'].map((id) => ({ ...startedTask, id, session: `s-${id}`, otherConversation: null }));

it('brings back the two that stood together by their conversations, and neither where one is gone or what was kept cannot be read', () => {
  expect(lastTwoOf({ open: 's-a', beside: 's-b', side: 'first' }, tasks)).toEqual({ open: 'a', beside: 'b', side: 'first' });
  expect(lastTwoOf({ open: 's-a', beside: 's-gone', side: 'first' }, tasks)).toBeNull();
  for (const kept of [null, 'two', { open: 's-a', beside: 's-b', side: 'left' }, { open: 's-a', beside: 's-a', side: 'first' }]) expect(lastTwoOf(kept, tasks)).toBeNull();
});
