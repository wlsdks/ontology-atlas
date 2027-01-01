import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useOpenedGone } from './use-opened-gone';

type Screen = Omit<Parameters<typeof useOpenedGone>[0], 'onGone'>;
const holding = (...keys: string[]) => (key: string) => keys.includes(key);
const open = (first: Screen) => {
  const told = vi.fn();
  const { rerender } = renderHook((now: Screen) => useOpenedGone({ ...now, onGone: told }), { initialProps: first });
  return { told, rerender };
};
const weekly = { key: 'weekly', title: 'Week 3' };

it('tells once, by its title, that the open file left the folder', () => {
  const { told, rerender } = open({ folder: '/work', opened: weekly, isListed: holding('weekly', 'scope') });
  rerender({ folder: '/work', opened: { key: 'weekly', title: 'weekly.md' }, isListed: holding('scope') });
  rerender({ folder: '/work', opened: null, isListed: holding('scope') });
  expect(told.mock.calls).toEqual([[expect.objectContaining(weekly)]]);
});

it('tells it also where the screen already shows the next file', () => {
  const { told, rerender } = open({ folder: '/work', opened: weekly, isListed: holding('weekly', 'scope') });
  rerender({ folder: '/work', opened: { key: 'scope', title: 'Scope' }, isListed: holding('scope') });
  expect(told).toHaveBeenCalledOnce();
});

it('tells of a file that left while the person was away, once the folder is read', () => {
  const { told, rerender } = open({ folder: '/work', opened: weekly, isListed: null });
  expect(told).not.toHaveBeenCalled();
  rerender({ folder: '/work', opened: weekly, isListed: holding('scope') });
  expect(told).toHaveBeenCalledOnce();
});

it('says nothing when the person opens another file or another folder', () => {
  const { told, rerender } = open({ folder: '/work', opened: weekly, isListed: holding('weekly', 'scope') });
  rerender({ folder: '/work', opened: { key: 'scope', title: 'Scope' }, isListed: holding('weekly', 'scope') });
  rerender({ folder: '/other', opened: null, isListed: holding('notes') });
  expect(told).not.toHaveBeenCalled();
});
