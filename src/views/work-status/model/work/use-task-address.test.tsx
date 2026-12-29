import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it } from 'vitest';

import type { MonitorAddress } from '@/widgets/work-monitor';
import { useTaskAddress } from './use-task-address';

type Address = Pick<MonitorAddress, 'tab' | 'task'>;
const plain: Address = { tab: 'sessions', task: null };
/** Writes wait here, as the router's do, until the test lets one arrive. */
let writes: string[] = [];
beforeEach(() => {
  writes = [];
});

function draw(address: Address, first: string | null) {
  return renderHook(() => {
    const [at, setAt] = useState(address);
    const [open, setOpen] = useState(first);
    useTaskAddress({ address: at, open, isListed: (task) => task !== 'gone', openTask: setOpen, nameTask: (task) => writes.push(task) });
    return { open, setOpen, goTo: setAt };
  }).result;
}
const says = (task: string | null, tab: Address['tab'] = 'sessions'): Address => ({ tab, task });

it('writes what is open into the address, once', () => {
  const screen = draw(plain, 'a');
  expect(writes).toEqual(['a']);
  act(() => screen.current.goTo(says('a')));
  act(() => screen.current.setOpen('a'));
  expect(writes).toEqual(['a']);
});

it('opens the task an entry names after Back, also over a place', () => {
  const screen = draw(says('a'), 'a');
  act(() => screen.current.goTo(says(null, 'worktrees')));
  act(() => screen.current.setOpen('b'));
  expect(writes).toEqual([]);
  act(() => screen.current.goTo(says('a')));
  expect(screen.current.open).toBe('a');
  act(() => screen.current.goTo(says('new')));
  expect(screen.current.open).toBe('new');
  expect(writes).toEqual([]);
});

it('takes no write of its own that arrives late for a move, so a second choice stands', () => {
  const screen = draw(says('a'), 'a');
  act(() => screen.current.setOpen('b'));
  act(() => screen.current.setOpen('c'));
  expect(writes).toEqual(['b', 'c']);
  act(() => screen.current.goTo(says('b')));
  expect(screen.current.open).toBe('c');
  act(() => screen.current.goTo(says('c')));
  expect(writes).toEqual(['b', 'c']);
});

it('comes back to the first choice after a second one that was on its way', () => {
  const screen = draw(says('a'), 'a');
  act(() => screen.current.setOpen('b'));
  act(() => screen.current.setOpen('a'));
  act(() => screen.current.goTo(says('b')));
  expect(screen.current.open).toBe('a');
  expect(writes).toEqual(['b', 'a']);
});

it('keeps what is open where the entry names a task that is gone', () => {
  const screen = draw(says('a'), 'a');
  act(() => screen.current.goTo(says('gone')));
  expect(screen.current.open).toBe('a');
  expect(writes).toEqual(['a']);
});

it('waits until it is settled what opens first', () => {
  const screen = draw(says('b'), null);
  expect(writes).toEqual([]);
  act(() => screen.current.setOpen('b'));
  expect(writes).toEqual([]);
});
