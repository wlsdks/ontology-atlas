// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';

import { keepStart, readKeptStart } from './kept-start';
import { deskOver } from './work-desk.fixture';
import { emptyStartBox, NEW_TASK } from './start-boxes';

afterEach(() => localStorage.clear());

it('brings back what was written for a new task, with its ticket, until it is started or cleared', () => {
  const takes = { ticket: 'T-26', repository: '/dev/shop', project: '/dev/shop' };
  keepStart({ ...emptyStartBox('1'), text: 'T-26: fix the cart', takes });
  expect(readKeptStart()).toMatchObject({ text: 'T-26: fix the cart', takes });
  const { desk } = deskOver([], {}, readKeptStart());
  expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: 'T-26: fix the cart', takes, project: '/dev/shop', branch: null });
  keepStart(emptyStartBox('1'));
  expect(readKeptStart()).toBeNull();
});

it('brings back every choice beside it, so it starts where the person meant it to', () => {
  const chosen = {
    project: '/dev/till', branch: 'fix/till', startsFrom: { kind: 'branch', reference: 'refs/heads/next' }, goesOnWith: 'refs/heads/fix/till', opensTerminalOnly: true,
    account: 'work', place: { slug: 'capabilities/pay', title: 'Pay', folder: 'src/pay' }, model: 'opus', rules: { kind: 'version', number: 3 },
  } as const;
  keepStart({ ...emptyStartBox('1'), text: 'Fix the till', ...chosen });
  const { desk } = deskOver([], {}, readKeptStart());
  expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: 'Fix the till', takes: null, ...chosen });
});

it('takes a choice that reads as no choice for none, and keeps the sentence', () => {
  localStorage.setItem('unsent-words:start-work', JSON.stringify({ text: 'Fix it', project: 4, startsFrom: { kind: 'branch' }, place: 'pay', rules: { kind: 'version' }, opensTerminalOnly: 'yes' }));
  expect({ ...emptyStartBox('1'), ...readKeptStart() }).toEqual({ ...emptyStartBox('1'), text: 'Fix it' });
});

it('reads what another program left there as nothing', () => {
  localStorage.setItem('unsent-words:start-work', '{"text":4}');
  expect(readKeptStart()).toBeNull();
  localStorage.setItem('unsent-words:start-work', 'Fix the cart');
  expect(readKeptStart()).toBeNull();
});
