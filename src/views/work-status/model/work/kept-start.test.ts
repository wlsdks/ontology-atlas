// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';

import { keepStart, readKeptStart } from './kept-start';
import { deskOver } from './work-desk.fixture';
import { NEW_TASK } from './start-boxes';

afterEach(() => localStorage.clear());

it('brings back what was written for a new task, with its ticket, until it is started or cleared', () => {
  const takes = { ticket: 'T-26', repository: '/dev/shop', project: '/dev/shop' };
  keepStart({ text: 'T-26: fix the cart', takes });
  expect(readKeptStart()).toEqual({ text: 'T-26: fix the cart', takes });
  const { desk } = deskOver([], {}, readKeptStart());
  expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: 'T-26: fix the cart', takes, project: '/dev/shop', branch: null });
  keepStart({ text: '', takes: null });
  expect(readKeptStart()).toBeNull();
});

it('reads what another program left there as nothing', () => {
  localStorage.setItem('unsent-words:start-work', '{"text":4}');
  expect(readKeptStart()).toBeNull();
  localStorage.setItem('unsent-words:start-work', 'Fix the cart');
  expect(readKeptStart()).toBeNull();
});
